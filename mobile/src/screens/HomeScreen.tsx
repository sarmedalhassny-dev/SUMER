import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Location from "expo-location";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { MapHandle, MapSelection, MapView } from "../MapView";
import { api } from "../api";
import { formatDistance, formatIqd, pick } from "../i18n";
import { useApp } from "../store";
import { C, R } from "../theme";
import { Profile, Station, VenueType } from "../types";
import { Btn, Card, Chip, Row, Seal, Txt, Wordmark } from "../ui";

const VENUES: (VenueType | "")[] = ["", "mall", "complex", "college", "hospital", "government"];

function distance(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function clock(seconds: number) {
  const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return (h ? h + ":" : "") + pad(m) + ":" + pad(s);
}

export default function HomeScreen() {
  const app = useApp();
  const { t, lang, profile, stations, scooters, plans, settings, refreshMap, refreshProfile, setProfile, errorText } = app;
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const map = useRef<MapHandle>(null);

  const [mode, setMode] = useState<"scooters" | "chargers">("scooters");
  const [venue, setVenue] = useState<VenueType | "">("");
  const [selected, setSelected] = useState<MapSelection>(null);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0); // re-renders every second while a trip is live
  const [receipt, setReceipt] = useState<Profile["receipt"] | null>(null);

  // Refresh vehicles and the rider's state whenever the map is shown, and every 30 s while it is.
  useFocusEffect(
    useCallback(() => {
      refreshMap();
      refreshProfile();
      const id = setInterval(() => refreshMap(), 30000);
      return () => clearInterval(id);
    }, [refreshMap, refreshProfile])
  );

  // One-second tick for live trip timers.
  const live = !!(profile?.activeRide || profile?.activeRental);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [live]);
  const [syncedAt, setSyncedAt] = useState(Date.now());
  useEffect(() => {
    setSyncedAt(Date.now());
  }, [profile]);
  const elapsed = (base: number) => base + Math.floor((Date.now() - syncedAt) / 1000);

  const locate = useCallback(async (fly: boolean) => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setMe(p);
      if (fly) map.current?.centerOn(p.lat, p.lng, 15);
    } catch {
      /* location is optional */
    }
  }, []);
  useEffect(() => {
    locate(false);
  }, [locate]);

  const shownStations = useMemo(() => stations.filter((s) => !venue || s.venueType === venue), [stations, venue]);
  const payg = plans.find((p) => p.code === "payg");

  const nearest = useMemo(() => {
    if (!me) return null;
    const list = mode === "scooters" ? scooters : shownStations.filter((s) => s.available > 0);
    let best: { d: number; item: any } | null = null;
    for (const item of list) {
      const d = distance(me, item);
      if (!best || d < best.d) best = { d, item };
    }
    return best;
  }, [me, mode, scooters, shownStations]);

  const selScooter = selected?.kind === "scooter" ? scooters.find((s) => s.code === selected.code) : undefined;
  const selStation = selected?.kind === "station" ? stations.find((s) => s.id === selected.id) : undefined;

  async function run(path: string, body: object) {
    setBusy(true);
    try {
      const p = await api<Profile>(path, { body });
      setProfile(p);
      if (p.receipt) setReceipt(p.receipt);
      setSelected(null);
      refreshMap();
    } catch (e) {
      Alert.alert("SUMER", errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const unlock = (code: string) => run("/api/me/rides/start", { scooterCode: code });
  const rent = (s: Station) => run("/api/me/chargers/rent", { stationId: s.id });
  const giveBack = (s: Station) => run("/api/me/chargers/return", { stationId: s.id });
  const endRide = () =>
    Alert.alert(t("end_ride"), t("end_ride_confirm"), [
      { text: "✕", style: "cancel" },
      { text: t("end_ride"), style: "destructive", onPress: () => run("/api/me/rides/end", me ? { lat: me.lat, lng: me.lng } : {}) },
    ]);
  const directions = (lat: number, lng: number) =>
    Linking.openURL("https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=" + lat + "," + lng);

  const ride = profile?.activeRide;
  const rental = profile?.activeRental;
  const rideSeconds = ride ? elapsed(ride.elapsedSeconds) : 0;
  const rideCost = ride
    ? ride.planCode === "payg" && payg
      ? (payg.unlockFeeIqd || 0) + (payg.perMinuteIqd || 0) * Math.max(1, Math.ceil(rideSeconds / 60))
      : 0
    : 0;
  const rentalSeconds = rental ? elapsed(rental.elapsedSeconds) : 0;
  const rentalCost = (() => {
    const free = Number(settings.charger_free_minutes || 10), hour = Number(settings.charger_hour_iqd || 1000), cap = Number(settings.charger_day_cap_iqd || 5000);
    const min = Math.ceil(rentalSeconds / 60);
    if (min <= free) return 0;
    return Math.floor(min / 1440) * cap + Math.min(Math.ceil((min % 1440) / 60) * hour, cap);
  })();

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <MapView ref={map} mode={mode} scooters={scooters} stations={shownStations} selected={selected} me={me} onSelect={setSelected} />

      {/* Top bar: brand + mode switch */}
      <View style={[st.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <Row justify="space-between">
          <Row gap={8}>
            <Seal size={34} />
            <Wordmark width={92} />
          </Row>
          <Pressable onPress={() => nav.navigate("Wallet")} style={st.balance}>
            <Txt weight="bold" size={13} color={C.gold2}>{formatIqd(profile?.balanceIqd ?? 0, lang)}</Txt>
          </Pressable>
        </Row>
        <Row style={st.segment}>
          {(["scooters", "chargers"] as const).map((m) => (
            <Pressable key={m} onPress={() => { setMode(m); setSelected(null); }} style={[st.segBtn, mode === m && st.segOn]}>
              <Txt weight="bold" size={14} center color={mode === m ? C.night : C.text}>
                {m === "scooters" ? "🛴 " + t("mode_scooters") : "🔋 " + t("mode_chargers")}
              </Txt>
            </Pressable>
          ))}
        </Row>
        {mode === "chargers" && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
            {VENUES.map((v) => (
              <Chip key={v || "all"} label={v ? t(("venue_" + v) as any) : t("venue_all")} active={venue === v} onPress={() => setVenue(v)} />
            ))}
          </ScrollView>
        )}
      </View>

      {/* Locate-me button */}
      <Pressable onPress={() => locate(true)} style={[st.fab, { bottom: 250 + insets.bottom }]} accessibilityLabel={t("locate")}>
        <Txt size={20} center>◎</Txt>
      </Pressable>

      {/* Bottom sheet */}
      <View style={[st.sheet, { paddingBottom: 14 }]}>
        {ride ? (
          <Card style={st.live}>
            <Row justify="space-between">
              <View>
                <Txt size={12} color={C.palm}>● {t("ride_active")}</Txt>
                <Txt weight="display" size={22}>{ride.scooterCode}</Txt>
              </View>
              <Txt size={13} color={C.muted}>🔋 {ride.battery}%</Txt>
            </Row>
            <Row justify="space-between" style={{ marginVertical: 14 }}>
              <View>
                <Txt size={12} color={C.muted}>{t("ride_time")}</Txt>
                <Txt weight="display" size={30} color={C.gold2}>{clock(rideSeconds)}</Txt>
              </View>
              <View>
                <Txt size={12} color={C.muted}>{t("ride_cost")}</Txt>
                <Txt weight="display" size={22}>{formatIqd(rideCost, lang)}</Txt>
              </View>
            </Row>
            <Btn title={t("end_ride")} kind="danger" loading={busy} onPress={endRide} />
          </Card>
        ) : null}

        {rental ? (
          <Card style={[st.live, ride ? { marginTop: 10 } : null]}>
            <Row justify="space-between">
              <View style={{ flex: 1 }}>
                <Txt size={12} color={C.palm}>● {t("charger_active")}</Txt>
                <Txt weight="bold" size={15}>{t("charger_from", { name: pick(rental, "stationName", lang) })}</Txt>
              </View>
              <View>
                <Txt weight="display" size={20} color={C.gold2}>{clock(rentalSeconds)}</Txt>
                <Txt size={12} color={C.muted}>{formatIqd(rentalCost, lang)} · {t("charger_cost")}</Txt>
              </View>
            </Row>
            {!selStation && (
              <Btn
                style={{ marginTop: 12 }}
                small
                kind="outline"
                title={t("scan_return")}
                onPress={() => nav.navigate("Scan", { purpose: "return" })}
              />
            )}
          </Card>
        ) : null}

        {selScooter && !ride ? (
          <Card style={{ marginTop: rental ? 10 : 0 }}>
            <Row justify="space-between">
              <View>
                <Txt size={12} color={C.muted}>{t("scooter")}</Txt>
                <Txt weight="display" size={24}>{selScooter.code}</Txt>
              </View>
              <View style={{ alignItems: "center" }}>
                <Txt weight="display" size={22} color={selScooter.battery < 30 ? C.danger : C.palm}>{selScooter.battery}%</Txt>
                <Txt size={12} color={C.muted}>{t("range_km", { n: Math.round(selScooter.battery * 0.4) })}</Txt>
              </View>
            </Row>
            <View style={st.batt}><View style={[st.battFill, { width: selScooter.battery + "%", backgroundColor: selScooter.battery < 30 ? C.danger : C.palm }]} /></View>
            {payg && <Txt size={13} color={C.muted}>{t("unlock_fee", { n: payg.unlockFeeIqd ?? 0, m: payg.perMinuteIqd ?? 0 })}{me ? "  ·  " + formatDistance(distance(me, selScooter), lang) : ""}</Txt>}
            <Row gap={10} style={{ marginTop: 14 }}>
              <Btn style={{ flex: 1 }} title={t("unlock")} loading={busy} onPress={() => unlock(selScooter.code)} />
              <Btn kind="dark" title="↗" onPress={() => directions(selScooter.lat, selScooter.lng)} />
            </Row>
          </Card>
        ) : null}

        {selStation ? (
          <Card style={{ marginTop: ride || rental ? 10 : 0 }}>
            <Txt size={12} color={C.gold}>{t(("venue_" + selStation.venueType) as any)} · {selStation.code}</Txt>
            <Txt weight="bold" size={18}>{pick(selStation, "name", lang)}</Txt>
            {!!pick(selStation, "address", lang) && <Txt size={13} color={C.muted}>{pick(selStation, "address", lang)}</Txt>}
            <Row gap={16} style={{ marginTop: 10 }}>
              <Txt size={14} color={selStation.available ? C.palm : C.danger}>🔋 {t("available_n", { n: selStation.available })}</Txt>
              <Txt size={14} color={C.muted}>⬚ {t("free_slots_n", { n: selStation.freeSlots })}</Txt>
            </Row>
            <Txt size={13} color={C.muted} style={{ marginTop: 4 }}>
              🕘 {t("open_hours")}: {selStation.hours === "00:00-24:00" ? t("hours_24") : "⁦" + selStation.hours.replace("-", " – ") + "⁩"}
            </Txt>
            <Row gap={10} style={{ marginTop: 14 }}>
              {rental ? (
                <Btn style={{ flex: 1 }} kind="green" title={t("return_here")} loading={busy} disabled={selStation.freeSlots < 1} onPress={() => giveBack(selStation)} />
              ) : (
                <Btn style={{ flex: 1 }} title={t("rent_here")} loading={busy} disabled={selStation.available < 1} onPress={() => rent(selStation)} />
              )}
              <Btn kind="dark" title="↗" onPress={() => directions(selStation.lat, selStation.lng)} />
            </Row>
          </Card>
        ) : null}

        {!ride && !selScooter && !selStation ? (
          <View style={{ marginTop: rental ? 10 : 0, gap: 10 }}>
            {nearest ? (
              <Pressable
                onPress={() => {
                  const it = nearest.item;
                  setSelected(mode === "scooters" ? { kind: "scooter", code: it.code } : { kind: "station", id: it.id });
                  map.current?.centerOn(it.lat, it.lng, 16);
                }}
                style={st.nearest}
              >
                <Txt size={14} center>
                  📍 {t(mode === "scooters" ? "nearest_scooter" : "nearest_station", { d: formatDistance(nearest.d, lang) })}
                </Txt>
              </Pressable>
            ) : null}
            <Btn
              title={"⌗  " + (mode === "scooters" ? t("scan_ride") : rental ? t("scan_return") : t("scan_rent"))}
              onPress={() => nav.navigate("Scan", { purpose: mode === "scooters" ? "ride" : rental ? "return" : "rent" })}
            />
          </View>
        ) : null}
      </View>

      {/* Receipt */}
      <Modal visible={!!receipt} transparent animationType="fade" onRequestClose={() => setReceipt(null)}>
        <View style={st.modalBack}>
          <Card style={{ width: "86%", alignItems: "center", gap: 6, paddingVertical: 28 }}>
            <Seal size={64} />
            <Txt weight="display" size={20} center style={{ marginTop: 10 }}>
              {receipt?.kind === "ride" ? t("receipt_ride") : t("receipt_charger")}
            </Txt>
            <Txt size={14} color={C.muted} center>{t("minutes_n", { n: receipt?.minutes ?? 0 })}</Txt>
            <Txt size={13} color={C.muted} center style={{ marginTop: 12 }}>{t("total")}</Txt>
            <Txt weight="display" size={34} color={C.gold2} center>{formatIqd(receipt?.costIqd ?? 0, lang)}</Txt>
            <Btn style={{ alignSelf: "stretch", marginTop: 16 }} title={t("done")} onPress={() => setReceipt(null)} />
          </Card>
        </View>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  top: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 16, gap: 10 },
  balance: { backgroundColor: "rgba(12,19,34,0.9)", borderColor: "rgba(212,162,76,0.5)", borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, borderRadius: R.pill },
  segment: { backgroundColor: "rgba(12,19,34,0.92)", borderRadius: R.pill, padding: 4, borderWidth: 1, borderColor: C.line },
  segBtn: { flex: 1, paddingVertical: 10, borderRadius: R.pill },
  segOn: { backgroundColor: C.gold },
  fab: {
    position: "absolute", right: 16, width: 48, height: 48, borderRadius: 24, backgroundColor: C.night2,
    borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center",
  },
  sheet: { position: "absolute", left: 12, right: 12, bottom: 0 },
  live: { borderColor: "rgba(123,192,67,0.45)" },
  nearest: { backgroundColor: "rgba(19,29,51,0.95)", borderRadius: R.pill, paddingVertical: 10, borderWidth: 1, borderColor: C.line },
  batt: { height: 6, borderRadius: 3, backgroundColor: C.night3, marginVertical: 12, overflow: "hidden" },
  battFill: { height: 6, borderRadius: 3 },
  modalBack: { flex: 1, backgroundColor: C.overlay, alignItems: "center", justifyContent: "center" },
});


