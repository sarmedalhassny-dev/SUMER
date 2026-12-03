import React, { useCallback, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { api } from "../api";
import { formatIqd, Key } from "../i18n";
import { useApp } from "../store";
import { C, R } from "../theme";
import { Btn, Card, Divider, Row, Seal, Txt } from "../ui";

const AMOUNTS = [5000, 10000, 25000, 50000];
const METHODS = [
  { code: "zaincash", label: "ZainCash", color: "#e2006a" },
  { code: "qicard", label: "Qi Card", color: "#f5b324" },
  { code: "fib", label: "FIB", color: "#1b9e77" },
  { code: "visa", label: "Visa / Mastercard", color: "#3b5bdb" },
];

interface Tx { id: number; amountIqd: number; kind: "topup" | "ride" | "charger" | "refund"; method: string | null; createdAt: string }

export default function WalletScreen() {
  const { t, lang, profile, refreshProfile, errorText } = useApp();
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState(10000);
  const [method, setMethod] = useState("zaincash");
  const [txs, setTxs] = useState<Tx[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const w = await api<{ balanceIqd: number; transactions: Tx[] }>("/api/me/wallet");
      setTxs(w.transactions);
    } catch {
      /* shown as empty list */
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  async function topUp() {
    setBusy(true);
    try {
      await api("/api/me/wallet/topup", { body: { amountIqd: amount, method } });
      await Promise.all([refreshProfile(), load()]);
    } catch (e) {
      Alert.alert("SUMER", errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.night }}
      contentContainerStyle={{ padding: 16, paddingTop: insets.top + 16, gap: 16 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { load(); refreshProfile(); }} tintColor={C.gold} />}
    >
      <View style={st.balanceCard}>
        <View style={st.sealBg}><Seal size={180} /></View>
        <Txt size={13} color="rgba(12,19,34,0.7)">{t("balance")}</Txt>
        <Txt weight="display" size={38} color={C.night}>{formatIqd(profile?.balanceIqd ?? 0, lang)}</Txt>
        <Txt size={13} color="rgba(12,19,34,0.7)">{profile?.user.fullName}</Txt>
      </View>

      <Card>
        <Txt weight="bold" size={16}>{t("top_up")}</Txt>
        <Txt size={12} color={C.muted} style={{ marginTop: 2 }}>{t("amount")}</Txt>
        <Row gap={8} style={{ marginTop: 8, flexWrap: "wrap" }}>
          {AMOUNTS.map((a) => (
            <Pressable key={a} onPress={() => setAmount(a)} style={[st.amount, amount === a && st.amountOn]}>
              <Txt weight="bold" size={14} center color={amount === a ? C.night : C.text}>{new Intl.NumberFormat("en-US").format(a)}</Txt>
            </Pressable>
          ))}
        </Row>
        <Txt size={12} color={C.muted} style={{ marginTop: 14 }}>{t("pay_with")}</Txt>
        <View style={{ gap: 8, marginTop: 8 }}>
          {METHODS.map((m) => (
            <Pressable key={m.code} onPress={() => setMethod(m.code)} style={[st.method, method === m.code && { borderColor: C.gold }]}>
              <Row gap={12}>
                <View style={[st.dot, { backgroundColor: m.color }]} />
                <Txt weight="medium" size={15} style={{ flex: 1 }}>{m.label}</Txt>
                <View style={[st.radio, method === m.code && st.radioOn]} />
              </Row>
            </Pressable>
          ))}
        </View>
        <Btn style={{ marginTop: 16 }} title={t("pay_now", { n: new Intl.NumberFormat("en-US").format(amount) })} loading={busy} onPress={topUp} />
        <Txt size={11} color={C.muted} center style={{ marginTop: 10 }}>{t("demo_note")}</Txt>
      </Card>

      <Card>
        <Txt weight="bold" size={16}>{t("transactions")}</Txt>
        <Divider />
        {txs.length === 0 ? (
          <Txt color={C.muted} size={14}>{t("no_transactions")}</Txt>
        ) : (
          txs.map((x) => (
            <Row key={x.id} justify="space-between" style={{ paddingVertical: 10 }}>
              <View>
                <Txt size={14}>{t(("tx_" + x.kind) as Key)}</Txt>
                <Txt size={12} color={C.muted}>{x.createdAt.slice(0, 16).replace("T", " ")}</Txt>
              </View>
              <Txt weight="bold" size={15} color={x.amountIqd > 0 ? C.palm : C.text}>
                {(x.amountIqd > 0 ? "+" : "") + formatIqd(x.amountIqd, lang)}
              </Txt>
            </Row>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  balanceCard: { backgroundColor: C.gold, borderRadius: R.lg, padding: 22, overflow: "hidden", gap: 4 },
  sealBg: { position: "absolute", right: -40, top: -30, opacity: 0.25 },
  amount: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: R.pill, borderWidth: 1, borderColor: C.line, minWidth: 74 },
  amountOn: { backgroundColor: C.gold, borderColor: C.gold },
  method: { padding: 14, borderRadius: R.md, borderWidth: 1, borderColor: C.line, backgroundColor: C.night2 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: C.muted },
  radioOn: { borderColor: C.gold, backgroundColor: C.gold },
});
