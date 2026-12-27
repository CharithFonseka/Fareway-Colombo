import { createContext, useContext, useEffect, useState, useSyncExternalStore, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { createApiClient, validateApiUrl } from '../api/client';
import { SessionController } from './session-controller';
import { sessionStorage } from './session-storage';

const AuthContext = createContext<SessionController | null>(null);
export function AuthProvider({ children }: PropsWithChildren) {
  const [controller] = useState(() => new SessionController(createApiClient(() =>
    validateApiUrl(process.env.EXPO_PUBLIC_API_URL, __DEV__)), sessionStorage));
  useEffect(() => {
    void controller.start();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void controller.revalidate();
    });
    return () => { listener.remove(); };
  }, [controller]);
  return <AuthContext.Provider value={controller}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const controller = useContext(AuthContext);
  if (!controller) throw new Error('AuthProvider is required.');
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { state, controller };
}
