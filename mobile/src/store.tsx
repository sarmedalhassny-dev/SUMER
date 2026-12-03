import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { I18nManager } from "react-native";
import * as SecureStore from "expo-secure-store";
import { api, ApiError, loadStoredSession, setToken } from "./api";
import { Key, Lang, translate } from "./i18n";
import { Plan, Profile, Scooter, Site, Station, Zone } from "./types";

const LANG_KEY = "sumer_lang";

interface AppState {
  ready: boolean;
  lang: Lang;
  rtl: boolean;
  /** true when our direction differs from the native layout direction, so rows must be reversed. */
  flip: boolean;
  t: (key: Key, vars?: Record<string, string | number>) => string;
  setLang: (lang: Lang) => void;
  profile: Profile | null;
  setProfile: (p: Profile | null) => void;
  refreshProfile: () => Promise<void>;
  stations: Station[];
  scooters: Scooter[];
  plans: Plan[];
  zones: Zone[];
  settings: Record<string, string>;
  refreshMap: () => Promise<void>;
  signIn: (p: Profile) => Promise<void>;
  signOut: () => Promise<void>;
  errorText: (e: unknown) => string;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [lang, setLangState] = useState<Lang>("ar");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [site, setSite] = useState<Site>({ settings: {}, plans: [], stations: [], zones: [] });
  const [scooters, setScooters] = useState<Scooter[]>([]);
  const mounted = useRef(true);

  const rtl = lang !== "en";
  const flip = rtl !== I18nManager.isRTL;
  const t = useCallback((key: Key, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    SecureStore.setItemAsync(LANG_KEY, l).catch(() => {});
  }, []);

  const refreshMap = useCallback(async () => {
    try {
      const [s, sc] = await Promise.all([api<Site>("/api/site"), api<Scooter[]>("/api/scooters")]);
      if (!mounted.current) return;
      setSite({ settings: s.settings || {}, plans: s.plans || [], stations: s.stations || [], zones: s.zones || [] });
      setScooters(sc || []);
    } catch {
      /* keep the last data; screens show their own errors */
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const p = await api<Profile>("/api/me");
      if (mounted.current) setProfile(p);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await setToken(null);
        if (mounted.current) setProfile(null);
      }
    }
  }, []);

  const signIn = useCallback(async (p: Profile) => {
    if (p.token) await setToken(p.token);
    setProfile(p);
  }, []);

  const signOut = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    await setToken(null);
    setProfile(null);
  }, []);

  const errorText = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError) {
        if (e.status === 0) return t("err_network");
        if (e.message === "outside_zone") return t("err_outside_zone", { name: e.data?.detail || "" });
        const key = ("err_" + e.message) as Key;
        const text = translate(lang, key);
        return text !== key ? text : t("err_generic");
      }
      return t("err_generic");
    },
    [lang, t]
  );

  useEffect(() => {
    mounted.current = true;
    (async () => {
      const stored = await SecureStore.getItemAsync(LANG_KEY).catch(() => null);
      if (stored === "ar" || stored === "en" || stored === "ku") setLangState(stored);
      const { hasToken } = await loadStoredSession();
      await Promise.all([hasToken ? refreshProfile() : Promise.resolve(), refreshMap()]);
      setReady(true);
    })();
    return () => {
      mounted.current = false;
    };
  }, [refreshMap, refreshProfile]);

  const value = useMemo<AppState>(
    () => ({
      ready, lang, rtl, flip, t, setLang, profile, setProfile, refreshProfile,
      stations: site.stations, scooters, plans: site.plans, zones: site.zones, settings: site.settings,
      refreshMap, signIn, signOut, errorText,
    }),
    [ready, lang, rtl, flip, t, setLang, profile, refreshProfile, site, scooters, refreshMap, signIn, signOut, errorText]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
