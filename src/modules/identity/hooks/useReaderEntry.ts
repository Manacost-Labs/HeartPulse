import { useEffect, useRef } from 'react';
import { parseSocialLoginProviders } from '../model/socialLoginProviders';

export function readerLoginStart(provider: string) {
  return '/api/auth/' + provider + '/start?readerLogin=1';
}

/** Respect a manual choice made while the sign-in site or provider configuration is loading. */
export function useReaderEntry(method: string | undefined, telegramOidc: boolean, socialProviders: unknown[],
  setMode: (mode: 'register') => void) {
  const stopped = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    const stop = () => { stopped.current = true; };
    for (const event of ['pointerdown', 'keydown', 'input']) {
      window.addEventListener(event, stop, { capture: true, signal: controller.signal });
    }
    const timer = window.setTimeout(stop, 5000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!method || stopped.current) return;
    if (method === 'register') {
      stopped.current = true;
      setMode('register');
      return;
    }
    const enabled = method === 'telegram' ? telegramOidc
      : parseSocialLoginProviders(socialProviders).some(item => item.provider === method);
    if (!enabled) return;
    stopped.current = true;
    window.location.replace(readerLoginStart(method));
  }, [method, telegramOidc, socialProviders, setMode]);
}
