import React, { useState } from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, ApiError, getServer, setServer } from "../api";
import { Key, LANGS } from "../i18n";
import { useApp } from "../store";
import { C } from "../theme";
import { Profile } from "../types";
import { Btn, Chip, Field, Row, Seal, Txt, Wordmark } from "../ui";

/** Welcome, sign-in and sign-up in one screen (the mobile app signs up on pay-as-you-go). */
export default function AuthScreen() {
  const { t, lang, setLang, signIn, errorText, refreshMap } = useApp();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [form, setForm] = useState({ fullName: "", phone: "", email: "", password: "", identity: "" });
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [server, setServerText] = useState(getServer());

  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    setErrors({});
    setMessage("");
    setBusy(true);
    try {
      const p =
        mode === "login"
          ? await api<Profile>("/api/auth/login", { body: { identity: form.identity, password: form.password } })
          : await api<Profile>("/api/auth/register", {
              body: { fullName: form.fullName, phone: form.phone, email: form.email, password: form.password, acceptTerms: terms },
            });
      await signIn(p);
    } catch (e) {
      if (e instanceof ApiError && e.errors) {
        const next: Record<string, string> = {};
        for (const [field, codes] of Object.entries(e.errors)) {
          const key = ("err_" + codes[0]) as Key;
          next[field.charAt(0).toLowerCase() + field.slice(1)] = t(key);
        }
        setErrors(next);
        if (next.terms) setMessage(t("accept_terms"));
      } else setMessage(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.night }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[st.wrap, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 30 }]} keyboardShouldPersistTaps="handled">
        <Row justify="center" gap={8}>
          {LANGS.map((l) => (
            <Chip key={l.code} label={l.label} active={lang === l.code} onPress={() => setLang(l.code)} />
          ))}
        </Row>

        <View style={st.hero}>
          <Image source={require("../../assets/scooter.png")} style={st.scooter} resizeMode="contain" />
          <View style={st.sealBack}><Seal size={220} /></View>
        </View>

        <Row justify="center" gap={10}>
          <Seal size={40} />
          <Wordmark width={150} />
        </Row>
        <Txt weight="display" size={24} center style={{ marginTop: 18 }}>{t("welcome_title")}</Txt>
        <Txt size={14} center color={C.muted} style={{ marginTop: 6, marginBottom: 24 }}>{t("welcome_sub")}</Txt>

        <View style={{ gap: 14 }}>
          {mode === "register" ? (
            <>
              <Field label={t("full_name")} value={form.fullName} onChangeText={set("fullName")} error={errors.fullName} autoComplete="name" />
              <Field label={t("phone")} value={form.phone} onChangeText={set("phone")} error={errors.phone} keyboardType="phone-pad" placeholder="07XX XXX XXXX" autoComplete="tel" />
              <Field label={t("email")} value={form.email} onChangeText={set("email")} error={errors.email} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
            </>
          ) : (
            <Field label={t("identity")} value={form.identity} onChangeText={set("identity")} keyboardType="email-address" autoCapitalize="none" />
          )}
          <Field label={t("password")} value={form.password} onChangeText={set("password")} error={errors.password} secureTextEntry autoCapitalize="none" />

          {mode === "register" && (
            <Pressable onPress={() => setTerms((v) => !v)}>
              <Row gap={10}>
                <View style={[st.check, terms && { backgroundColor: C.gold, borderColor: C.gold }]}>
                  {terms ? <Txt size={13} color={C.night} center>✓</Txt> : null}
                </View>
                <Txt size={13} style={{ flex: 1 }} color={errors.terms ? C.danger : C.text}>{t("accept_terms")}</Txt>
              </Row>
            </Pressable>
          )}

          {message ? <Txt size={13} color={C.danger} center>{message}</Txt> : null}
          <Btn title={mode === "login" ? t("login") : t("register")} loading={busy} onPress={submit} />
          <Pressable onPress={() => { setMode(mode === "login" ? "register" : "login"); setErrors({}); setMessage(""); }}>
            <Txt size={14} center color={C.gold2} style={{ paddingVertical: 8 }}>
              {mode === "login" ? t("no_account") : t("have_account")}
            </Txt>
          </Pressable>

          {/* Server address, so the app can be pointed at the computer running the SUMER server. */}
          <Pressable onPress={() => setShowServer((v) => !v)}>
            <Txt size={12} center color={C.muted}>⚙ {t("server")}</Txt>
          </Pressable>
          {showServer && (
            <View style={{ gap: 8 }}>
              <Field label={t("server")} value={server} onChangeText={setServerText} keyboardType="url" autoCapitalize="none" autoCorrect={false} />
              <Txt size={12} color={C.muted}>{t("server_hint")}</Txt>
              <Btn small kind="outline" title={t("save")} onPress={async () => { await setServer(server); await refreshMap(); setShowServer(false); }} />
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 22 },
  hero: { height: 260, alignItems: "center", justifyContent: "center", marginVertical: 10 },
  sealBack: { position: "absolute", opacity: 0.45 },
  scooter: { height: 250, width: 200, zIndex: 2 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: C.muted, justifyContent: "center" },
});
