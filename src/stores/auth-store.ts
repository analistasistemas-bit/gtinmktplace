import { create } from 'zustand';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { queryClient } from '@/lib/query-client';
import { useSupportStore } from '@/stores/support-store';
import { enviarSessaoParaExtensao, identidadeExtensao } from '@/lib/extensao-ponte';

export interface Profile {
  id: string;
  is_admin: boolean;
  is_active: boolean;
  allowed_menus: string[];
  /** ADR-0222: permissões além de admin (hoje só `criar_kits`). */
  permissoes?: string[];
  nome: string;
  org_id: string | null;
  is_super_admin: boolean;
}

interface LoadProfileOptions {
  blocking?: boolean;
}

interface AuthState {
  user: User | null;
  session: Session | null;
  loading: boolean;
  profile: Profile | null;
  profileLoading: boolean;
  // Erro de rede ao carregar o perfil (ADR-0153, D5) — diferente de "sem perfil": preserva o
  // último perfil conhecido em vez de zerar, para a UI não confundir offline com sem permissão.
  profileOffline: boolean;
  hydrate: () => Promise<void>;
  setSession: (s: Session | null) => void;
  loadProfile: (userId: string, options?: LoadProfileOptions) => Promise<void>;
}

let profileRequestGeneration = 0;

// ADR-0189 D-4: a extensão recebe o access token (o refresh fica aqui) e a identidade usuário:org:suporte.
// Reenvia quando um dos dois muda — login/renovação/logout mudam o token; perfil carregado e início/fim de
// suporte mudam a org sem evento de auth. undefined = nada enviado ainda.
let enviadoParaExtensao: string | null | undefined;
let observandoExtensao = false;
function sincronizarExtensao() {
  const session = useAuthStore.getState().session;
  const chave = session ? `${session.access_token}|${identidadeExtensao(session)}` : null;
  if (chave === enviadoParaExtensao) return;
  enviadoParaExtensao = chave;
  void enviarSessaoParaExtensao(session);
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: null,
  loading: true,
  profile: null,
  profileLoading: true,
  profileOffline: false,
  hydrate: async () => {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user ?? null;
    set({ session: data.session, user, loading: false });
    if (user) {
      void get().loadProfile(user.id);
    } else {
      set({ profile: null, profileLoading: false });
    }
    if (!observandoExtensao) {
      observandoExtensao = true;
      useAuthStore.subscribe(sincronizarExtensao);
      useSupportStore.subscribe(sincronizarExtensao);
    }
    sincronizarExtensao();
    supabase.auth.onAuthStateChange((_event, session) => {
      const previousUserId = get().user?.id ?? null;
      const user = session?.user ?? null;
      if (!user) {
        // Logout: limpa o cache do react-query — sem isso, dados por-org (financeiro, publicação,
        // mensagens) ficam retidos em memória além do logout e podem vazar pra próxima conta que
        // logar na mesma aba (staleness client-side; a RLS do servidor continua protegendo).
        if (previousUserId) queryClient.clear();
        useSupportStore.getState().clear();
        set({ session, user: null, profile: null, profileLoading: false, profileOffline: false });
        return;
      }

      const sameLoadedUser = previousUserId === user.id && !get().profileLoading;
      if (sameLoadedUser) {
        set({ session, user });
      } else {
        // Troca de conta na mesma aba (não só 1ª carga): mesmo motivo do logout acima.
        if (previousUserId && previousUserId !== user.id) {
          queryClient.clear();
          useSupportStore.getState().clear();
        }
        set({ session, user, profile: null, profileOffline: false });
      }
      void get().loadProfile(user.id, { blocking: !sameLoadedUser });
    });
  },
  setSession: (session) => set({ session, user: session?.user ?? null }),
  loadProfile: async (userId, options = {}) => {
    const requestGeneration = ++profileRequestGeneration;
    const blocking = options.blocking ?? true;
    if (blocking) set({ profileLoading: true });
    const { data, error } = await supabase
      .from('profiles')
      .select('id,is_admin,is_active,allowed_menus,permissoes,nome,org_id,is_super_admin')
      .eq('id', userId)
      .maybeSingle();
    if (
      requestGeneration !== profileRequestGeneration
      || get().user?.id !== userId
    ) return;
    if (error) {
      // Falha de rede não é "sem perfil" (ADR-0153, D5): preserva o último perfil conhecido e
      // só marca o estado degradado — zerar aqui derrubaria o operador para /sem-acesso.
      set({ profileOffline: true, profileLoading: false });
      return;
    }
    set({ profile: (data as Profile) ?? null, profileLoading: false, profileOffline: false });
  },
}));
