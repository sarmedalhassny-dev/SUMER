import React, { useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { api } from "../api";
import { formatIqd, pick } from "../i18n";
import { useApp } from "../store";
import { C } from "../theme";
import { Profile } from "../types";
import { Btn, Card, Row, Txt } from "../ui";

export default function PlansScreen() {
  const { t, lang, plans, profile, setProfile, errorText } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const current = profile?.subscriptions.find((s) => s.status === "active" || s.status === "pending");

  async function subscribe(code: string) {
    setBusy(code);
    try {
      // Payment is collected when the team activates the subscription (same flow as the website).
      const p = await api<Profile>("/api/me/subscriptions", { body: { plan: code, paymentMethod: "zaincash" } });
      setProfile(p);
    } catch (e) {
      Alert.alert("SUMER", errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.night }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Txt size={14} color={C.muted}>{t("plans_sub")}</Txt>
      {plans
        .filter((p) => p.code !== "business")
        .map((p) => {
          const mine = current?.planCode === p.code;
          return (
            <Card key={p.code} style={[p.featured ? st.featured : null, mine ? { borderColor: C.palm } : null]}>
              <Row justify="space-between" align="flex-start">
                <View style={{ flex: 1 }}>
                  <Txt weight="display" size={19}>{pick(p, "name", lang)}</Txt>
                  <Txt size={13} color={C.muted} style={{ marginTop: 4 }}>{pick(p, "desc", lang)}</Txt>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  {p.priceIqd ? (
                    <>
                      <Txt weight="display" size={20} color={C.gold2}>{formatIqd(p.priceIqd, lang)}</Txt>
                      <Txt size={12} color={C.muted}>{t("per_month")}</Txt>
                    </>
                  ) : (
                    <Txt weight="display" size={18} color={C.gold2}>{formatIqd(p.perMinuteIqd, lang)}{t("per_minute")}</Txt>
                  )}
                </View>
              </Row>
              {mine ? (
                <Txt weight="bold" color={C.palm} style={{ marginTop: 12 }}>
                  ✓ {current?.status === "active" ? t("current_plan") : t("sub_pending")}
                </Txt>
              ) : p.subscribable ? (
                <Btn
                  style={{ marginTop: 14 }}
                  small
                  kind={p.featured ? "gold" : "outline"}
                  title={t("subscribe")}
                  disabled={!!current}
                  loading={busy === p.code}
                  onPress={() => subscribe(p.code)}
                />
              ) : null}
            </Card>
          );
        })}
    </ScrollView>
  );
}

const st = StyleSheet.create({
  featured: { borderColor: C.gold, backgroundColor: "#1d2a47" },
});
