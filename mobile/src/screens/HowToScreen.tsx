import React, { useRef, useState } from "react";
import { Dimensions, FlatList, Image, Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import * as SecureStore from "expo-secure-store";
import { Key } from "../i18n";
import { useApp } from "../store";
import { C } from "../theme";
import { Btn, Row, Txt } from "../ui";

export const HOWTO_KEY = "sumer_howto_done";
const W = Dimensions.get("window").width;

const PAGES: { glyph: string; image?: any; title: Key; desc: Key; colors: [string, string] }[] = [
  { glyph: "📍", title: "howto_1_t", desc: "howto_1_d", colors: ["#22407a", "#0c1322"] },
  { glyph: "⌗", title: "howto_2_t", desc: "howto_2_d", colors: ["#a97a2c", "#0c1322"] },
  { glyph: "", image: require("../../assets/scooter.png"), title: "howto_3_t", desc: "howto_3_d", colors: ["#5f9a35", "#0c1322"] },
  { glyph: "🧭", title: "howto_4_t", desc: "howto_4_d", colors: ["#3b5bdb", "#0c1322"] },
  { glyph: "🔒", title: "howto_5_t", desc: "howto_5_d", colors: ["#9a6634", "#0c1322"] },
];

/** Five-step guide to riding, shown after sign-up and from the map's help button. */
export default function HowToScreen() {
  const { t } = useApp();
  const nav = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList>(null);
  const [page, setPage] = useState(0);

  const finish = async () => {
    await SecureStore.setItemAsync(HOWTO_KEY, "1").catch(() => {});
    nav.goBack();
  };
  const next = () => (page < PAGES.length - 1 ? list.current?.scrollToIndex({ index: page + 1 }) : finish());

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      <FlatList
        ref={list}
        data={PAGES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p) => p.title}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}
        renderItem={({ item, index }) => (
          <LinearGradient colors={item.colors} style={{ width: W, flex: 1, paddingTop: insets.top + 60, paddingHorizontal: 30 }}>
            <View style={st.art}>
              <View style={st.ring} />
              {item.image ? (
                <Image source={item.image} style={{ width: 170, height: 220 }} resizeMode="contain" />
              ) : (
                <Txt size={96} center>{item.glyph}</Txt>
              )}
            </View>
            <Txt size={13} color={C.gold2} center style={{ marginTop: 34, letterSpacing: 1 }}>{index + 1} / {PAGES.length}</Txt>
            <Txt weight="display" size={30} center style={{ marginTop: 8 }}>{t(item.title)}</Txt>
            <Txt size={16} center color={C.muted} style={{ marginTop: 12, lineHeight: 26 }}>{t(item.desc)}</Txt>
          </LinearGradient>
        )}
      />
      <View style={[st.footer, { paddingBottom: insets.bottom + 18 }]}>
        <Row justify="center" gap={8} style={{ marginBottom: 18 }}>
          {PAGES.map((p, i) => (
            <View key={p.title} style={[st.dot, i === page && st.dotOn]} />
          ))}
        </Row>
        <Btn title={page === PAGES.length - 1 ? t("start_riding") : t("next")} onPress={next} />
        <Pressable onPress={finish} style={{ paddingVertical: 12 }}>
          <Txt size={14} center color={C.muted}>{t("skip")}</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  art: { height: 260, alignItems: "center", justifyContent: "center" },
  ring: {
    position: "absolute", width: 240, height: 240, borderRadius: 120, borderWidth: 1,
    borderColor: "rgba(240,201,119,0.35)", backgroundColor: "rgba(255,255,255,0.04)",
  },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 24 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.25)" },
  dotOn: { width: 22, backgroundColor: C.gold },
});
