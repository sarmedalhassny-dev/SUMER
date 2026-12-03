import React, { useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { getServer, setServer, siteUrl } from "../api";
import { LANGS, pick } from "../i18n";
import { useApp } from "../store";
import { C } from "../theme";
import { Btn, Card, Chip, Divider, Field, Row, Seal, Txt } from "../ui";

export default function AccountScreen() {
  const { t, lang, setLang, profile, settings, signOut, refreshMap, refreshProfile } = useApp();
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [server, setServerText] = useState(getServer());
  const user = profile?.user;
  const sub = profile?.subscriptions.find((s) => s.status === "active" || s.status === "pending");

  const Item = ({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) => (
    <Pressable onPress={onPress} style={({ pressed }) => [{ paddingVertical: 14, opacity: pressed ? 0.6 : 1 }]}>
      <Row gap={14}>
        <Txt size={18}>{icon}</Txt>
        <Txt size={15} style={{ flex: 1 }}>{label}</Txt>
        <Txt size={16} color={C.muted}>›</Txt>
      </Row>
    </Pressable>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.night }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 16, gap: 14 }}>
      <Card>
        <Row gap={14}>
          <View style={st.avatar}><Txt weight="display" size={22} color={C.night} center>{(user?.fullName || "S").charAt(0)}</Txt></View>
          <View style={{ flex: 1 }}>
            <Txt weight="bold" size={17}>{user?.fullName}</Txt>
            <Txt size={13} color={C.muted}>{"⁦" + (user?.phone || "") + "⁩"}</Txt>
            <Txt size={12} color={user?.status === "verified" ? C.palm : C.gold}>
              {user?.status === "verified" ? "✓ " + t("verified") : "• " + t("pending_verify")}
            </Txt>
          </View>
        </Row>
      </Card>

      <Card>
        <Item icon="⭐" label={sub ? t("current_plan") + ": " + pick(sub, "planName", lang) : t("plans")} onPress={() => nav.navigate("Plans")} />
        <Divider />
        <Item
          icon="💬"
          label={t("support")}
          onPress={() => Linking.openURL("https://wa.me/" + (settings.whatsapp || "+9647817602170").replace(/\D/g, ""))}
        />
        <Divider />
        <Item icon="🌐" label={t("website")} onPress={() => Linking.openURL(siteUrl())} />
      </Card>

      <Card>
        <Txt weight="bold" size={15}>{t("language")}</Txt>
        <Row gap={8} style={{ marginTop: 12 }}>
          {LANGS.map((l) => (
            <Chip key={l.code} label={l.label} active={lang === l.code} onPress={() => setLang(l.code)} />
          ))}
        </Row>
      </Card>

      <Card style={{ gap: 10 }}>
        <Field label={t("server")} value={server} onChangeText={setServerText} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
        <Txt size={12} color={C.muted}>{t("server_hint")}</Txt>
        <Btn
          small
          kind="outline"
          title={t("save")}
          onPress={async () => {
            await setServer(server);
            await Promise.all([refreshMap(), refreshProfile()]);
            Alert.alert("SUMER", "✓");
          }}
        />
      </Card>

      <Btn kind="dark" title={t("logout")} onPress={signOut} />
      <Row justify="center" gap={8} style={{ marginTop: 8, opacity: 0.6 }}>
        <Seal size={22} />
        <Txt size={12} color={C.muted}>SUMER · v1.0</Txt>
      </Row>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: C.gold, justifyContent: "center" },
});
