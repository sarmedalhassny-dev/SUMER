import React, { useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import { api } from "../api";
import { Key } from "../i18n";
import { useApp } from "../store";
import { C } from "../theme";
import { Btn, Chip, Field, Row, tap, Txt } from "../ui";

const KINDS = ["damaged", "battery", "brakes", "lock", "parking", "other"] as const;

/** Report a problem with a scooter (damage, brakes, bad parking…). */
export default function ReportScreen() {
  const { t, errorText } = useApp();
  const nav = useNavigation<any>();
  const initialCode: string = useRoute<any>().params?.scooterCode ?? "";
  const [kind, setKind] = useState<(typeof KINDS)[number]>("damaged");
  const [code, setCode] = useState(initialCode);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      await api("/api/me/issues", { body: { kind, scooterCode: code, note } });
      tap("success");
      Alert.alert("SUMER", t("thanks"));
      nav.goBack();
    } catch (e) {
      Alert.alert("SUMER", errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.night }} contentContainerStyle={{ padding: 20, gap: 16 }}>
      <Row gap={8} style={{ flexWrap: "wrap" }}>
        {KINDS.map((k) => (
          <Chip key={k} label={t(("issue_" + k) as Key)} active={kind === k} onPress={() => setKind(k)} />
        ))}
      </Row>
      <Field label={t("scooter")} value={code} onChangeText={setCode} autoCapitalize="characters" placeholder={t("code_placeholder_ride")} />
      <View>
        <Field label={t("issue_note")} value={note} onChangeText={setNote} multiline style={{ minHeight: 110, textAlignVertical: "top" }} />
      </View>
      <Btn title={t("send")} loading={busy} onPress={send} />
    </ScrollView>
  );
}
