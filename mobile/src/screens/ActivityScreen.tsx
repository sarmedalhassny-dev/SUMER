import React, { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { api } from "../api";
import { formatIqd, pick } from "../i18n";
import { useApp } from "../store";
import { C, R } from "../theme";
import { Card, LargeTitle, Row, Txt } from "../ui";

interface Ride { id: number; scooterCode: string; status: string; startedAt: string; minutes: number | null; costIqd: number | null }
interface Rental {
  id: number; status: string; startedAt: string; minutes: number | null; costIqd: number | null;
  stationNameAr: string; stationNameEn: string; stationNameKu: string;
  returnNameAr: string | null; returnNameEn: string | null; returnNameKu: string | null;
}

export default function ActivityScreen() {
  const { t, lang } = useApp();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<"rides" | "chargers">("rides");
  const [rides, setRides] = useState<Ride[]>([]);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState<{ rides: number; km: number; co2Kg: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, c, s] = await Promise.all([api<Ride[]>("/api/me/rides"), api<Rental[]>("/api/me/chargers"), api("/api/me/stats")]);
      setRides(r);
      setRentals(c);
      setStats(s);
    } catch {
      /* keep previous */
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const when = (v: string) => v.slice(0, 16);

  return (
    <View style={{ flex: 1, backgroundColor: C.night, paddingTop: insets.top + 12 }}>
      <View style={{ paddingHorizontal: 16 }}>
        <LargeTitle title={t("tab_activity")} />
        <Row gap={10} style={{ marginVertical: 12 }}>
          {[
            { v: stats?.rides ?? 0, l: t("stats_rides"), c: C.gold2 },
            { v: stats?.km ?? 0, l: t("stats_km"), c: "#5b9dff" },
            { v: stats?.co2Kg ?? 0, l: t("stats_co2"), c: C.palm },
          ].map((x) => (
            <View key={x.l} style={st.stat}>
              <Txt weight="display" size={24} center color={x.c}>{String(x.v)}</Txt>
              <Txt size={11} center color={C.muted}>{x.l}</Txt>
            </View>
          ))}
        </Row>
      </View>
      <Row style={st.segment}>
        {(["rides", "chargers"] as const).map((k) => (
          <Pressable key={k} onPress={() => setTab(k)} style={[st.seg, tab === k && st.segOn]}>
            <Txt weight="bold" size={14} center color={tab === k ? C.night : C.text}>{t(k)}</Txt>
          </Pressable>
        ))}
      </Row>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 10 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={C.gold} />}
      >
        {tab === "rides" &&
          (rides.length === 0 ? (
            <Txt center color={C.muted} style={{ marginTop: 40 }}>{t("no_rides")}</Txt>
          ) : (
            rides.map((r) => (
              <Card key={r.id}>
                <Row justify="space-between">
                  <View>
                    <Txt weight="bold" size={16}>🛴 {r.scooterCode}</Txt>
                    <Txt size={12} color={C.muted}>{when(r.startedAt)}</Txt>
                  </View>
                  {r.status === "active" ? (
                    <Txt color={C.palm} weight="bold">{t("ongoing")}</Txt>
                  ) : (
                    <View style={{ alignItems: "flex-end" }}>
                      <Txt weight="bold" size={15}>{formatIqd(r.costIqd, lang)}</Txt>
                      <Txt size={12} color={C.muted}>{t("minutes_n", { n: r.minutes ?? 0 })}</Txt>
                    </View>
                  )}
                </Row>
              </Card>
            ))
          ))}
        {tab === "chargers" &&
          (rentals.length === 0 ? (
            <Txt center color={C.muted} style={{ marginTop: 40 }}>{t("no_chargers")}</Txt>
          ) : (
            rentals.map((r) => (
              <Card key={r.id}>
                <Row justify="space-between" align="flex-start">
                  <View style={{ flex: 1 }}>
                    <Txt weight="bold" size={15}>🔋 {pick(r, "stationName", lang)}</Txt>
                    {r.returnNameAr ? <Txt size={13} color={C.muted}>→ {pick(r, "returnName", lang)}</Txt> : null}
                    <Txt size={12} color={C.muted}>{when(r.startedAt)}</Txt>
                  </View>
                  {r.status === "active" ? (
                    <Txt color={C.palm} weight="bold">{t("ongoing")}</Txt>
                  ) : (
                    <View style={{ alignItems: "flex-end" }}>
                      <Txt weight="bold" size={15}>{formatIqd(r.costIqd, lang)}</Txt>
                      <Txt size={12} color={C.muted}>{t("minutes_n", { n: r.minutes ?? 0 })}</Txt>
                    </View>
                  )}
                </Row>
              </Card>
            ))
          ))}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  stat: { flex: 1, backgroundColor: C.card, borderRadius: 16, paddingVertical: 14 },
  segment: { marginHorizontal: 16, backgroundColor: C.night2, borderRadius: R.pill, padding: 4, borderWidth: 1, borderColor: C.line },
  seg: { flex: 1, paddingVertical: 10, borderRadius: R.pill },
  segOn: { backgroundColor: C.gold },
});
