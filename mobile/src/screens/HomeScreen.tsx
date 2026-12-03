import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Location from "expo-location";
import * as Speech from "expo-speech";
import * as SecureStore from "expo-secure-store";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { MapHandle, MapSelection, MapView } from "../MapView";
import { api } from "../api";
import { formatDistance, formatIqd, Key, pick } from "../i18n";
import { arrow, distanceM, distanceToRoute, getRoute, instruction, LatLng, Place, Route, searchPlaces } from "../nav";
import { useApp } from "../store";
import { C, F, R } from "../theme";
import { Profile, Station, VenueType } from "../types";
import { Btn, Chip, Glass, Row, Seal, tap, Txt, Wordmark } from "../ui";
import { HOWTO_KEY } from "./HowToScreen";

const VENUES: (VenueType | "")[] = ["", "mall", "complex", "college", "hospital", "government"];

function clock(seconds: number) {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (h ? h + ":" : "") + pad(m) + ":" + pad(s);
}

export default function HomeScreen() {
  const { t, lang, profile, stations, scooters, plans, zones, settings, refreshMap, refreshProfile, setProfile, errorText } = useApp();
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const map = useRef<MapHandle>(null);

  const [mode, setMode] = useState<"scooters" | "chargers">("scooters");
  const [venue, setVenue] = useState<VenueType | "">("");
  const [selected, setSelected] = useState<MapSelection>(null);
  const [me, setMe] = useState<LatLng | null>(null);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  const [receipt, setReceipt] = useState<Profile["receipt"] | null>(null);
  const [safetyFor, setSafetyFor] = useState<string | null>(null);
  const [checks, setChecks] = useState([false, false, false]);

  // Navigation
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [dest, setDest] = useState<Place | null>(null);
  const [route, setRoute] = useState<Route | null>(null);
  const [stepIdx, setStepIdx] = useState(1);
  const [voice, setVoice] = useState(true);
  const [recalc, setRecalc] = useState(false);
  const lastRecalc = useRef(0);

  const ride = profile?.activeRide;
  const rental = profile?.activeRental;
  const reservation = profile?.reservation;
  const verified = profile?.kyc?.status === "approved" && !!profile?.card;

  // First launch: show the riding guide once.
  useEffect(() => {
    SecureStore.getItemAsync(HOWTO_KEY).then((v) => { if (!v) nav.navigate("HowTo"); }).catch(() => {});
  }, [nav]);

  useFocusEffect(
    useCallback(() => {
      refreshMap();
      refreshProfile();
      const id = setInterval(() => refreshMap(), 30000);
      return () => clearInterval(id);
    }, [refreshMap, refreshProfile])
  );

  // One-second tick for live timers (ride, rental, reservation countdown).
  const live = !!(ride || rental || reservation);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [live]);
  const [syncedAt, setSyncedAt] = useState(Date.now());
  useEffect(() => { setSyncedAt(Date.now()); }, [profile]);
  const since = Math.floor((Date.now() - syncedAt) / 1000);

  // Location: one fix normally, continuous tracking during a ride (for navigation).
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== "granted") return;
        if (ride) {
          sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 4 }, (pos) =>
            setMe({ lat: pos.coords.latitude, lng: pos.coords.longitude })
          );
        } else {
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          setMe({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        }
      } catch {
        /* location is optional */
      }
    })();
    return () => sub?.remove();
  }, [ride]);

  // Clear navigation when the ride ends.
  useEffect(() => {
    if (!ride) { setRoute(null); setDest(null); Speech.stop(); }
  }, [ride]);

  const speak = useCallback((text: string) => {
    if (!voice) return;
    Speech.stop();
    Speech.speak(text, { language: lang === "en" ? "en-US" : "ar", rate: 0.95 });
  }, [voice, lang]);

  // Turn-by-turn: advance steps as the rider passes them, re-route when off course.
  useEffect(() => {
    if (!route || !me) return;
    const step = route.steps[stepIdx];
    if (step && distanceM(me, step.location) < 22) {
      const nextIdx = Math.min(stepIdx + 1, route.steps.length - 1);
      if (step.type === "arrive") {
        speak(t("arrived"));
        tap("success");
        setRoute(null);
        return;
      }
      setStepIdx(nextIdx);
      speak(instruction(route.steps[nextIdx], lang));
      return;
    }
    if (dest && distanceToRoute(me, route.coords) > 45 && Date.now() - lastRecalc.current > 15000) {
      lastRecalc.current = Date.now();
      setRecalc(true);
      getRoute(me, dest)
        .then((r) => { setRoute(r); setStepIdx(1); speak(t("recalculating")); })
        .catch(() => {})
        .finally(() => setRecalc(false));
    }
  }, [me, route, stepIdx, dest, lang, speak, t]);

  // Debounced place search.
  useEffect(() => {
    if (!searchOpen) return;
    const q = query.trim();
    if (q.length < 2) { setResults([]); return; }
    const id = setTimeout(() => {
      setSearching(true);
      searchPlaces(q, me).then(setResults).catch(() => setResults([])).finally(() => setSearching(false));
    }, 350);
    return () => clearTimeout(id);
  }, [query, searchOpen, me]);

  async function chooseDestination(p: Place) {
    setSearchOpen(false);
    setDest(p);
    if (!me) return;
    try {
      const r = await getRoute(me, p);
      setRoute(r);
      setStepIdx(1);
      tap("success");
      speak(instruction(r.steps[1] ?? r.steps[0], lang));
    } catch {
      Alert.alert("SUMER", t("err_generic"));
    }
  }

  const shownStations = useMemo(() => stations.filter((s) => !venue || s.venueType === venue), [stations, venue]);
  const shownScooters = useMemo(() => {
    // The rider's own reserved scooter is hidden from the public list; show it to them.
    if (!reservation || scooters.some((s) => s.code === reservation.scooterCode)) return scooters;
    return [...scooters, { code: reservation.scooterCode, lat: reservation.lat, lng: reservation.lng, battery: reservation.battery }];
  }, [scooters, reservation]);
  const payg = plans.find((p) => p.code === "payg");

  const nearest = useMemo(() => {
    if (!me) return null;
    const list: any[] = mode === "scooters" ? shownScooters : shownStations.filter((s) => s.available > 0);
    let best: { d: number; item: any } | null = null;
    for (const item of list) {
      const d = distanceM(me, item);
      if (!best || d < best.d) best = { d, item };
    }
    return best;
  }, [me, mode, shownScooters, shownStations]);

  // Smart pick: the fullest battery within 600 m (falls back to the nearest).
  const smart = useMemo(() => {
    if (!me || mode !== "scooters") return null;
    const near = shownScooters.map((s) => ({ s, d: distanceM(me, s) })).filter((x) => x.d < 600);
    if (!near.length) return null;
    return near.sort((a, b) => b.s.battery - a.s.battery || a.d - b.d)[0];
  }, [me, mode, shownScooters]);

  const selScooter = selected?.kind === "scooter" ? shownScooters.find((s) => s.code === selected.code) : undefined;
  const selStation = selected?.kind === "station" ? stations.find((s) => s.id === selected.id) : undefined;

  async function run(path: string, body?: object, method?: string) {
    setBusy(true);
    try {
      const p = await api<Profile>(path, { body, method });
      setProfile(p);
      if (p.receipt) setReceipt(p.receipt);
      refreshMap();
      return p;
    } catch (e: any) {
      tap("error");
      const code = e?.message as string;
      if (code === "card_required" || code?.startsWith("kyc_")) {
        Alert.alert("SUMER", errorText(e), [{ text: t("cancel"), style: "cancel" }, { text: t("verify_now"), onPress: () => nav.navigate("Verify") }]);
      } else Alert.alert("SUMER", errorText(e));
      return null;
    } finally {
      setBusy(false);
    }
  }

  function askUnlock(code: string) {
    if (!verified) {
      nav.navigate("Verify");
      return;
    }
    setChecks([false, false, false]);
    setSafetyFor(code);
  }
  async function unlock() {
    const code = safetyFor!;
    setSafetyFor(null);
    const p = await run("/api/me/rides/start", { scooterCode: code });
    if (p) { tap("success"); setSelected(null); }
  }
  const reserve = (code: string) => run("/api/me/reserve", { scooterCode: code }).then((p) => p && tap("success"));
  const cancelReservation = () => run("/api/me/reserve", undefined, "DELETE");
  const rent = (s: Station) => (verified ? run("/api/me/chargers/rent", { stationId: s.id }).then(() => setSelected(null)) : nav.navigate("Verify"));
  const giveBack = (s: Station) => run("/api/me/chargers/return", { stationId: s.id }).then(() => setSelected(null));
  const directions = (lat: number, lng: number) =>
    Linking.openURL("https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=" + lat + "," + lng);

  const rideSeconds = ride ? ride.elapsedSeconds + since : 0;
  const rideCost = ride && ride.planCode === "payg" && payg
    ? (payg.unlockFeeIqd || 0) + (payg.perMinuteIqd || 0) * Math.max(1, Math.ceil(rideSeconds / 60))
    : 0;
  const rentalSeconds = rental ? rental.elapsedSeconds + since : 0;
  const rentalCost = (() => {
    const free = Number(settings.charger_free_minutes || 10), hour = Number(settings.charger_hour_iqd || 1000), cap = Number(settings.charger_day_cap_iqd || 5000);
    const min = Math.ceil(rentalSeconds / 60);
    if (min <= free) return 0;
    return Math.floor(min / 1440) * cap + Math.min(Math.ceil((min % 1440) / 60) * hour, cap);
  })();
  const resLeft = reservation ? Math.max(0, reservation.secondsLeft - since) : 0;
  useEffect(() => { if (reservation && resLeft === 0) refreshProfile(); }, [reservation, resLeft, refreshProfile]);

  const step = route?.steps[stepIdx];
  const stepDist = step && me ? distanceM(me, step.location) : 0;
  const remainingM = route && me ? Math.max(0, route.steps.slice(stepIdx).reduce((n, s) => n + s.distance, 0)) : 0;
  const etaMin = route ? Math.max(1, Math.round((remainingM / Math.max(route.distance, 1)) * route.duration / 60)) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <MapView
        ref={map}
        mode={mode}
        scooters={ride ? [] : shownScooters}
        stations={shownStations}
        selected={selected}
        me={me}
        onSelect={(s) => { if (s) tap(); setSelected(s); }}
        zones={zones}
        route={route?.coords ?? null}
        follow={!!route}
      />

      {/* ---------- Top ---------- */}
      <View style={[st.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        {route && step ? (
          <Glass style={st.navBanner} intensity={60}>
            <Row gap={14}>
              <View style={st.navArrow}><Txt size={34} center color={C.night}>{arrow(step)}</Txt></View>
              <View style={{ flex: 1 }}>
                <Txt weight="display" size={24}>{formatDistance(stepDist, lang)}</Txt>
                <Txt weight="medium" size={15} numberOfLines={2}>{recalc ? t("recalculating") : instruction(step, lang)}</Txt>
              </View>
            </Row>
          </Glass>
        ) : (
          <>
            <Glass style={st.brandBar}>
              <Row justify="space-between">
                <Row gap={8}>
                  <Seal size={32} />
                  <Wordmark width={86} />
                </Row>
                <Row gap={8}>
                  <Pressable onPress={() => nav.navigate("HowTo")} style={st.iconBtn} accessibilityLabel={t("howto")}>
                    <Txt weight="bold" size={15} center>?</Txt>
                  </Pressable>
                  <Pressable onPress={() => nav.navigate("Wallet")} style={st.balance}>
                    <Txt weight="bold" size={13} color={C.gold2}>{formatIqd(profile?.balanceIqd ?? 0, lang)}</Txt>
                  </Pressable>
                </Row>
              </Row>
            </Glass>
            {!ride && (
              <Glass style={st.segment}>
                <Row>
                  {(["scooters", "chargers"] as const).map((m) => (
                    <Pressable key={m} onPress={() => { tap(); setMode(m); setSelected(null); }} style={[st.segBtn, mode === m && st.segOn]}>
                      <Txt weight="bold" size={14} center color={mode === m ? C.night : C.text}>
                        {m === "scooters" ? "🛴  " + t("mode_scooters") : "🔋  " + t("mode_chargers")}
                      </Txt>
                    </Pressable>
                  ))}
                </Row>
              </Glass>
            )}
            {mode === "chargers" && !ride && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
                {VENUES.map((v) => (
                  <Chip key={v || "all"} label={v ? t(("venue_" + v) as Key) : t("venue_all")} active={venue === v} onPress={() => setVenue(v)} />
                ))}
              </ScrollView>
            )}
            {!verified && !ride && (
              <Pressable onPress={() => nav.navigate("Verify")}>
                <Glass style={st.verify}>
                  <Row gap={10}>
                    <Txt size={20}>🪪</Txt>
                    <Txt size={13} weight="medium" style={{ flex: 1 }}>
                      {profile?.kyc?.status === "review" ? t("err_kyc_review") : t("verify_banner")}
                    </Txt>
                    <Txt size={13} weight="bold" color={C.gold2}>{t("verify_now")}</Txt>
                  </Row>
                </Glass>
              </Pressable>
            )}
          </>
        )}
      </View>

      {/* Locate me */}
      <Pressable
        onPress={() => { tap(); if (me) map.current?.centerOn(me.lat, me.lng, 16); }}
        style={[st.fab, { bottom: (ride ? 280 : 230) + insets.bottom }]}
        accessibilityLabel={t("locate")}
      >
        <Txt size={20} center color="#5b9dff">➤</Txt>
      </Pressable>

      {/* ---------- Bottom sheet ---------- */}
      <View style={st.sheet}>
        {ride ? (
          <Glass style={st.card} intensity={60}>
            {!route ? (
              <Pressable onPress={() => { setQuery(""); setResults([]); setSearchOpen(true); }} style={st.whereTo}>
                <Row gap={10}>
                  <Txt size={18} color="#5b9dff">⌕</Txt>
                  <Txt size={16} weight="medium" color={C.muted} style={{ flex: 1 }}>{dest ? dest.name : t("where_to")}</Txt>
                </Row>
              </Pressable>
            ) : (
              <Row justify="space-between" style={{ marginBottom: 12 }}>
                <View style={{ flex: 1 }}>
                  <Txt weight="display" size={22} color={C.palm}>{t("arrive_in", { m: etaMin })}</Txt>
                  <Txt size={13} color={C.muted} numberOfLines={1}>{formatDistance(remainingM, lang)} · {dest?.name}</Txt>
                </View>
                <Row gap={8}>
                  <Pressable onPress={() => { setVoice((v) => !v); Speech.stop(); }} style={st.iconBtn}>
                    <Txt size={16} center>{voice ? "🔊" : "🔇"}</Txt>
                  </Pressable>
                  <Pressable onPress={() => { setRoute(null); setDest(null); Speech.stop(); }} style={[st.iconBtn, { width: undefined, paddingHorizontal: 14 }]}>
                    <Txt size={13} weight="bold" color={C.danger}>{t("nav_end")}</Txt>
                  </Pressable>
                </Row>
              </Row>
            )}
            <Row justify="space-between" style={{ marginTop: 6 }}>
              <View>
                <Txt size={12} color={C.palm}>● {t("ride_active")} · {ride.scooterCode}</Txt>
                <Txt weight="display" size={30} color={C.gold2}>{clock(rideSeconds)}</Txt>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Txt size={12} color={C.muted}>{t("ride_cost")}</Txt>
                <Txt weight="display" size={20}>{formatIqd(rideCost, lang)}</Txt>
              </View>
            </Row>
            <Btn style={{ marginTop: 14 }} title={"📷  " + t("end_ride")} kind="danger" onPress={() => nav.navigate("EndRide")} />
          </Glass>
        ) : null}

        {rental ? (
          <Glass style={[st.card, ride ? { marginTop: 10 } : null, { borderColor: "rgba(123,192,67,0.45)" }]}>
            <Row justify="space-between">
              <View style={{ flex: 1 }}>
                <Txt size={12} color={C.palm}>● {t("charger_active")}</Txt>
                <Txt weight="bold" size={15}>{t("charger_from", { name: pick(rental, "stationName", lang) })}</Txt>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Txt weight="display" size={20} color={C.gold2}>{clock(rentalSeconds)}</Txt>
                <Txt size={12} color={C.muted}>{formatIqd(rentalCost, lang)} · {t("charger_cost")}</Txt>
              </View>
            </Row>
            {!selStation && !ride && (
              <Btn style={{ marginTop: 12 }} small kind="outline" title={t("scan_return")} onPress={() => nav.navigate("Scan", { purpose: "return" })} />
            )}
          </Glass>
        ) : null}

        {selScooter && !ride ? (
          <Glass style={[st.card, rental ? { marginTop: 10 } : null]} intensity={60}>
            <Row gap={14}>
              <Image source={require("../../assets/scooter.png")} style={st.scooterImg} resizeMode="contain" />
              <View style={{ flex: 1 }}>
                <Txt size={12} color={C.muted}>{t("scooter")}{smart?.s.code === selScooter.code ? "  ·  ✨ " + t("smart_pick") : ""}</Txt>
                <Txt weight="display" size={24}>{selScooter.code}</Txt>
                <Row gap={8} style={{ marginTop: 4 }}>
                  <View style={st.batt}><View style={[st.battFill, { width: (selScooter.battery + "%") as any, backgroundColor: selScooter.battery < 30 ? C.danger : C.palm }]} /></View>
                  <Txt weight="bold" size={13} color={selScooter.battery < 30 ? C.danger : C.palm}>{selScooter.battery}%</Txt>
                </Row>
                <Txt size={12} color={C.muted} style={{ marginTop: 4 }}>
                  {t("range_km", { n: Math.round(selScooter.battery * 0.4) })}{me ? "  ·  " + formatDistance(distanceM(me, selScooter), lang) : ""}
                </Txt>
              </View>
              <Pressable onPress={() => nav.navigate("Report", { scooterCode: selScooter.code })} hitSlop={10}>
                <Txt size={18}>⚠︎</Txt>
              </Pressable>
            </Row>
            {payg ? <Txt size={13} color={C.muted} style={{ marginTop: 10 }}>{t("unlock_fee", { n: payg.unlockFeeIqd ?? 0, m: payg.perMinuteIqd ?? 0 })}</Txt> : null}
            {reservation?.scooterCode === selScooter.code ? (
              <Row justify="space-between" style={{ marginTop: 10 }}>
                <Txt size={13} weight="bold" color={C.gold2}>⏱ {t("reserved")} · {clock(resLeft)}</Txt>
                <Pressable onPress={cancelReservation}><Txt size={13} color={C.danger}>{t("cancel_reservation")}</Txt></Pressable>
              </Row>
            ) : null}
            <Row gap={10} style={{ marginTop: 14 }}>
              <Btn style={{ flex: 1 }} title={t("unlock")} loading={busy} onPress={() => askUnlock(selScooter.code)} />
              {reservation?.scooterCode !== selScooter.code && (
                <Btn kind="dark" title={"⏱"} onPress={() => (verified ? reserve(selScooter.code) : nav.navigate("Verify"))} />
              )}
              <Btn kind="dark" title="↗" onPress={() => directions(selScooter.lat, selScooter.lng)} />
            </Row>
          </Glass>
        ) : null}

        {selStation ? (
          <Glass style={[st.card, ride || rental ? { marginTop: 10 } : null]} intensity={60}>
            <Row gap={12}>
              <View style={st.stationIcon}><Txt size={24} center>🔋</Txt></View>
              <View style={{ flex: 1 }}>
                <Txt size={12} color={C.gold}>{t(("venue_" + selStation.venueType) as Key)} · {selStation.code}</Txt>
                <Txt weight="bold" size={17}>{pick(selStation, "name", lang)}</Txt>
                {!!pick(selStation, "address", lang) && <Txt size={12} color={C.muted}>{pick(selStation, "address", lang)}</Txt>}
              </View>
            </Row>
            <Row gap={10} style={{ marginTop: 12 }}>
              <View style={st.metric}><Txt weight="display" size={22} center color={selStation.available ? C.palm : C.danger}>{selStation.available}</Txt><Txt size={11} center color={C.muted}>{t("available_n", { n: "" }).trim()}</Txt></View>
              <View style={st.metric}><Txt weight="display" size={22} center>{selStation.freeSlots}</Txt><Txt size={11} center color={C.muted}>{t("free_slots_n", { n: "" }).trim()}</Txt></View>
              <View style={st.metric}><Txt weight="bold" size={14} center>{selStation.hours === "00:00-24:00" ? t("hours_24") : selStation.hours.replace("-", "–")}</Txt><Txt size={11} center color={C.muted}>{t("open_hours")}</Txt></View>
            </Row>
            <Row gap={10} style={{ marginTop: 14 }}>
              {rental ? (
                <Btn style={{ flex: 1 }} kind="green" title={t("return_here")} loading={busy} disabled={selStation.freeSlots < 1} onPress={() => giveBack(selStation)} />
              ) : (
                <Btn style={{ flex: 1 }} title={t("rent_here")} loading={busy} disabled={selStation.available < 1} onPress={() => rent(selStation)} />
              )}
              <Btn kind="dark" title="↗" onPress={() => directions(selStation.lat, selStation.lng)} />
            </Row>
          </Glass>
        ) : null}

        {!ride && !selScooter && !selStation ? (
          <View style={{ marginTop: rental ? 10 : 0, gap: 10 }}>
            {reservation ? (
              <Pressable onPress={() => { setSelected({ kind: "scooter", code: reservation.scooterCode }); map.current?.centerOn(reservation.lat, reservation.lng, 17); }}>
                <Glass style={st.pill}><Txt size={14} center weight="medium" color={C.gold2}>⏱ {t("reserved")}: {reservation.scooterCode} · {clock(resLeft)}</Txt></Glass>
              </Pressable>
            ) : smart ? (
              <Pressable onPress={() => { tap(); setSelected({ kind: "scooter", code: smart.s.code }); map.current?.centerOn(smart.s.lat, smart.s.lng, 17); }}>
                <Glass style={st.pill}><Txt size={14} center weight="medium">✨ {t("smart_pick")}: {smart.s.code} · {smart.s.battery}% · {formatDistance(smart.d, lang)}</Txt></Glass>
              </Pressable>
            ) : nearest ? (
              <Pressable onPress={() => {
                const it = nearest.item;
                setSelected(mode === "scooters" ? { kind: "scooter", code: it.code } : { kind: "station", id: it.id });
                map.current?.centerOn(it.lat, it.lng, 16);
              }}>
                <Glass style={st.pill}><Txt size={14} center>📍 {t(mode === "scooters" ? "nearest_scooter" : "nearest_station", { d: formatDistance(nearest.d, lang) })}</Txt></Glass>
              </Pressable>
            ) : null}
            <Btn
              title={"⌗   " + (mode === "scooters" ? t("scan_ride") : rental ? t("scan_return") : t("scan_rent"))}
              onPress={() => (verified || rental ? nav.navigate("Scan", { purpose: mode === "scooters" ? "ride" : rental ? "return" : "rent" }) : nav.navigate("Verify"))}
            />
          </View>
        ) : null}
      </View>

      {/* ---------- Safety checklist before unlocking ---------- */}
      <Modal visible={!!safetyFor} transparent animationType="slide" onRequestClose={() => setSafetyFor(null)}>
        <Pressable style={st.modalBack} onPress={() => setSafetyFor(null)} />
        <View style={[st.modalSheet, { paddingBottom: insets.bottom + 18 }]}>
          <View style={st.grabber} />
          <Txt weight="display" size={22}>{t("safety_title")}</Txt>
          <Txt size={13} color={C.muted} style={{ marginBottom: 8 }}>{safetyFor}</Txt>
          {(["safety_helmet", "safety_brakes", "safety_rules"] as Key[]).map((k, i) => (
            <Pressable key={k} onPress={() => { tap(); setChecks((c) => c.map((v, j) => (j === i ? !v : v))); }} style={st.checkRow}>
              <Row gap={12}>
                <View style={[st.check, checks[i] && { backgroundColor: C.palm, borderColor: C.palm }]}>
                  {checks[i] ? <Txt size={14} center color={C.night}>✓</Txt> : null}
                </View>
                <Txt size={15} style={{ flex: 1 }}>{t(k)}</Txt>
              </Row>
            </Pressable>
          ))}
          <Btn style={{ marginTop: 14 }} title={t("unlock_now")} disabled={!checks.every(Boolean)} loading={busy} onPress={unlock} />
        </View>
      </Modal>

      {/* ---------- Destination search ---------- */}
      <Modal visible={searchOpen} animationType="slide" onRequestClose={() => setSearchOpen(false)}>
        <View style={{ flex: 1, backgroundColor: C.night, paddingTop: insets.top + 10 }}>
          <Row gap={10} style={{ paddingHorizontal: 16 }}>
            <View style={st.searchBox}>
              <Row gap={8}>
                <Txt size={16} color={C.muted}>⌕</Txt>
                <TextInput
                  autoFocus
                  value={query}
                  onChangeText={setQuery}
                  placeholder={t("search_place")}
                  placeholderTextColor="rgba(244,239,228,0.4)"
                  style={{ flex: 1, color: C.text, fontFamily: F.body, fontSize: 16, paddingVertical: 10 }}
                  returnKeyType="search"
                />
                {searching ? <ActivityIndicator color={C.gold} /> : null}
              </Row>
            </View>
            <Pressable onPress={() => setSearchOpen(false)}><Txt size={15} color={C.gold2}>{t("cancel")}</Txt></Pressable>
          </Row>
          <FlatList
            data={results}
            keyExtractor={(p, i) => p.lat + "," + p.lng + i}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 16 }}
            ListEmptyComponent={query.trim().length >= 2 && !searching ? <Txt center color={C.muted} style={{ marginTop: 30 }}>{t("no_results")}</Txt> : undefined}
            ItemSeparatorComponent={() => <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: C.line }} />}
            renderItem={({ item }) => (
              <Pressable onPress={() => chooseDestination(item)} style={({ pressed }) => [{ paddingVertical: 14, opacity: pressed ? 0.6 : 1 }]}>
                <Row gap={12}>
                  <View style={st.placeIcon}><Txt size={15} center>📍</Txt></View>
                  <View style={{ flex: 1 }}>
                    <Txt weight="medium" size={15} numberOfLines={1}>{item.name}</Txt>
                    <Txt size={12} color={C.muted} numberOfLines={1}>{item.detail}</Txt>
                  </View>
                  {me ? <Txt size={12} color={C.muted}>{formatDistance(distanceM(me, item), lang)}</Txt> : null}
                </Row>
              </Pressable>
            )}
          />
        </View>
      </Modal>

      {/* ---------- Charger receipt ---------- */}
      <Modal visible={!!receipt && receipt.kind === "charger"} transparent animationType="fade" onRequestClose={() => setReceipt(null)}>
        <View style={st.center}>
          <Glass style={{ width: "86%", alignItems: "center", gap: 6, paddingVertical: 28, paddingHorizontal: 20 }} intensity={70}>
            <Seal size={64} />
            <Txt weight="display" size={20} center style={{ marginTop: 10 }}>{t("receipt_charger")}</Txt>
            <Txt size={14} color={C.muted} center>{t("minutes_n", { n: receipt?.minutes ?? 0 })}</Txt>
            <Txt weight="display" size={34} color={C.gold2} center style={{ marginTop: 10 }}>{formatIqd(receipt?.costIqd ?? 0, lang)}</Txt>
            <Btn style={{ alignSelf: "stretch", marginTop: 16 }} title={t("done")} onPress={() => setReceipt(null)} />
          </Glass>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 14, gap: 10 },
  brandBar: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 22 },
  navBanner: { padding: 16, borderRadius: 22, borderColor: "rgba(91,157,255,0.5)" },
  navArrow: { width: 58, height: 58, borderRadius: 16, backgroundColor: "#5b9dff", justifyContent: "center" },
  balance: { backgroundColor: "rgba(212,162,76,0.14)", borderColor: "rgba(212,162,76,0.5)", borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7, borderRadius: R.pill },
  iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.08)", justifyContent: "center", alignItems: "center" },
  segment: { borderRadius: R.pill, padding: 4 },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: R.pill },
  segOn: { backgroundColor: C.gold },
  verify: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderColor: "rgba(212,162,76,0.55)" },
  fab: {
    position: "absolute", right: 16, width: 48, height: 48, borderRadius: 24, backgroundColor: C.night2,
    borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center",
  },
  sheet: { position: "absolute", left: 10, right: 10, bottom: 10 },
  card: { padding: 18, borderRadius: 26 },
  whereTo: { backgroundColor: "rgba(255,255,255,0.08)", borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, marginBottom: 10 },
  pill: { borderRadius: R.pill, paddingVertical: 11, paddingHorizontal: 14 },
  scooterImg: { width: 64, height: 84 },
  batt: { flex: 1, height: 6, borderRadius: 3, backgroundColor: C.night3, overflow: "hidden" },
  battFill: { height: 6, borderRadius: 3 },
  stationIcon: { width: 50, height: 50, borderRadius: 14, backgroundColor: "rgba(123,192,67,0.15)", justifyContent: "center" },
  metric: { flex: 1, backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 12, paddingVertical: 8 },
  modalBack: { flex: 1, backgroundColor: C.overlay },
  modalSheet: { backgroundColor: C.night2, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22, gap: 6 },
  grabber: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.25)", marginBottom: 10 },
  checkRow: { paddingVertical: 12 },
  check: { width: 26, height: 26, borderRadius: 8, borderWidth: 1.5, borderColor: C.muted, justifyContent: "center" },
  searchBox: { flex: 1, backgroundColor: C.night2, borderRadius: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line },
  placeIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.night3, justifyContent: "center" },
  center: { flex: 1, backgroundColor: C.overlay, alignItems: "center", justifyContent: "center" },
});
