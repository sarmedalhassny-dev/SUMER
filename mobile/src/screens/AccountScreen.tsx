import React, { useState } from "react";
import { Alert, Linking, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { getServer, setServer, siteUrl } from "../api";
import { LANGS, pick } from "../i18n";
import { useApp } from "../store";
import { C } from "../theme";
import { Btn, Chip, Field, Group, LargeTitle, ListItem, Row, Seal, Txt } from "../ui";

/** Account in the style of iOS Settings: grouped, inset lists. */
export default function AccountScreen() {
  const { t, lang, setLang, profile, settings, signOut, refreshMap, refreshProfile } = useApp();
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const [server, setServerText] = useState(getServer());
  const [showServer, setShowServer] = useState(false);
  const user = profile?.user;
  const sub = profile?.subscriptions.find((s) => s.status === "active" || s.status === "pending");
  const kyc = profile?.kyc?.status;
  const card = profile?.card;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.night }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: 40, gap: 22 }}>
      <LargeTitle title={t("tab_account")} />

      <Row gap={14} style={st.profile}>
        <View style={st.avatar}><Txt weight="display" size={26} color={C.night} center>{(user?.fullName || "S").charAt(0)}</Txt></View>
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={18}>{user?.fullName}</Txt>
          <Txt size={13} color={C.muted}>{"⁦" + (user?.phone || "") + "⁩"}</Txt>
        </View>
        <View style={[st.badge, { backgroundColor: kyc === "approved" ? "rgba(123,192,67,0.18)" : "rgba(212,162,76,0.18)" }]}>
          <Txt size={12} weight="bold" color={kyc === "approved" ? C.palm : C.gold2}>
            {kyc === "approved" ? "✓ " + t("status_approved") : kyc ? t(("status_" + kyc) as any) : t("status_none")}
          </Txt>
        </View>
      </Row>

      <Group title={t("verification").toUpperCase()}>
        <ListItem icon="🪪" iconBg="#22407a" label={t("verification")}
          value={kyc ? t(("status_" + kyc) as any) : t("status_none")} onPress={() => nav.navigate("Verify")} />
        <ListItem icon="💳" iconBg="#3b5bdb" label={t("payment_card")}
          value={card ? card.brand.toUpperCase() + " •••• " + card.last4 : t("not_linked")} onPress={() => nav.navigate("Verify")} />
      </Group>

      <Group>
        <ListItem icon="⭐" iconBg="#a97a2c" label={t("plans")} value={sub ? pick(sub, "planName", lang) : ""} onPress={() => nav.navigate("Plans")} />
        <ListItem icon="🛴" iconBg="#5f9a35" label={t("howto")} onPress={() => nav.navigate("HowTo")} />
        <ListItem icon="⚠︎" iconBg="#9a6634" label={t("report_issue")} onPress={() => nav.navigate("Report")} />
      </Group>

      <Group title={t("help").toUpperCase()}>
        <ListItem icon="💬" iconBg="#1f9d55" label={t("support")}
          onPress={() => Linking.openURL("https://wa.me/" + (settings.whatsapp || "+9647817602170").replace(/\D/g, ""))} />
        <ListItem icon="🌐" iconBg="#334155" label={t("website")} onPress={() => Linking.openURL(siteUrl())} />
        <ListItem icon="⚙" iconBg="#334155" label={t("server")} value={showServer ? "" : getServer().replace(/^https?:\/\//, "")} onPress={() => setShowServer((v) => !v)} />
      </Group>

      {showServer && (
        <View style={{ gap: 10 }}>
          <Field label={t("server")} value={server} onChangeText={setServerText} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
          <Txt size={12} color={C.muted}>{t("server_hint")}</Txt>
          <Btn small kind="outline" title={t("save")} onPress={async () => {
            await setServer(server);
            await Promise.all([refreshMap(), refreshProfile()]);
            setShowServer(false);
            Alert.alert("SUMER", "✓");
          }} />
        </View>
      )}

      <Group title={t("language").toUpperCase()}>
        <Row gap={8} style={{ padding: 12 }}>
          {LANGS.map((l) => (
            <Chip key={l.code} label={l.label} active={lang === l.code} onPress={() => setLang(l.code)} />
          ))}
        </Row>
      </Group>

      <Group>
        <ListItem icon="⎋" iconBg="#7f1d1d" label={t("logout")} danger onPress={signOut} />
      </Group>

      <Row justify="center" gap={8} style={{ opacity: 0.6 }}>
        <Seal size={22} />
        <Txt size={12} color={C.muted}>SUMER · v2.0</Txt>
      </Row>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  profile: { backgroundColor: C.card, borderRadius: 18, padding: 16 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.gold, justifyContent: "center" },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
});
