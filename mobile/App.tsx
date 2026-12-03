import React from "react";
import { ActivityIndicator, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { DarkTheme, NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { useFonts } from "expo-font";
import { ReadexPro_400Regular, ReadexPro_600SemiBold } from "@expo-google-fonts/readex-pro";
import {
  IBMPlexSansArabic_400Regular, IBMPlexSansArabic_500Medium, IBMPlexSansArabic_700Bold,
} from "@expo-google-fonts/ibm-plex-sans-arabic";
import { AppProvider, useApp } from "./src/store";
import { C, F } from "./src/theme";
import { Seal, Txt } from "./src/ui";
import HomeScreen from "./src/screens/HomeScreen";
import ScanScreen from "./src/screens/ScanScreen";
import AuthScreen from "./src/screens/AuthScreen";
import WalletScreen from "./src/screens/WalletScreen";
import ActivityScreen from "./src/screens/ActivityScreen";
import AccountScreen from "./src/screens/AccountScreen";
import PlansScreen from "./src/screens/PlansScreen";
import HowToScreen from "./src/screens/HowToScreen";
import VerifyScreen from "./src/screens/VerifyScreen";
import EndRideScreen from "./src/screens/EndRideScreen";
import ReportScreen from "./src/screens/ReportScreen";

const Stack = createNativeStackNavigator();
const Tabs = createBottomTabNavigator();

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: C.night, card: C.night2, primary: C.gold, text: C.text, border: C.line },
};

function TabIcon({ glyph, focused }: { glyph: string; focused: boolean }) {
  return <Txt size={20} center color={focused ? C.gold : C.muted}>{glyph}</Txt>;
}

function MainTabs() {
  const { t } = useApp();
  const tabs = [
    { name: "Map", component: HomeScreen, label: t("tab_map"), glyph: "◉" },
    { name: "Activity", component: ActivityScreen, label: t("tab_activity"), glyph: "≋" },
    { name: "Wallet", component: WalletScreen, label: t("tab_wallet"), glyph: "▣" },
    { name: "Account", component: AccountScreen, label: t("tab_account"), glyph: "◍" },
  ];

  return (
    <Tabs.Navigator
      initialRouteName="Map"
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: C.night2, borderTopColor: C.line, height: 64, paddingTop: 6 },
        tabBarActiveTintColor: C.gold,
        tabBarInactiveTintColor: C.muted,
        tabBarLabelStyle: { fontFamily: F.medium, fontSize: 12, marginBottom: 6 },
      }}
    >
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          component={tab.component}
          options={{ tabBarLabel: tab.label, tabBarIcon: ({ focused }) => <TabIcon glyph={tab.glyph} focused={focused} /> }}
        />
      ))}
    </Tabs.Navigator>
  );
}

function Root() {
  const { ready, profile, t } = useApp();
  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: C.night, alignItems: "center", justifyContent: "center", gap: 24 }}>
        <Seal size={120} />
        <ActivityIndicator color={C.gold} />
      </View>
    );
  }
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.night } }}>
        {profile ? (
          <>
            <Stack.Screen name="Main" component={MainTabs} />
            <Stack.Screen name="Scan" component={ScanScreen} options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
            <Stack.Screen name="HowTo" component={HowToScreen} options={{ presentation: "fullScreenModal", animation: "fade" }} />
            <Stack.Screen name="Verify" component={VerifyScreen} options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
            <Stack.Screen name="EndRide" component={EndRideScreen} options={{ presentation: "fullScreenModal", animation: "slide_from_bottom" }} />
            <Stack.Screen
              name="Report"
              component={ReportScreen}
              options={{
                headerShown: true,
                presentation: "modal",
                title: t("report_issue"),
                headerStyle: { backgroundColor: C.night2 },
                headerTintColor: C.gold,
                headerTitleStyle: { fontFamily: F.bold },
              }}
            />
            <Stack.Screen
              name="Plans"
              component={PlansScreen}
              options={{
                headerShown: true,
                title: t("plans"),
                headerStyle: { backgroundColor: C.night2 },
                headerTintColor: C.gold,
                headerTitleStyle: { fontFamily: F.bold },
              }}
            />
          </>
        ) : (
          <Stack.Screen name="Auth" component={AuthScreen} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    ReadexPro_400Regular,
    ReadexPro_600SemiBold,
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_700Bold,
  });
  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: C.night }} />;
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="light" />
        <Root />
      </AppProvider>
    </SafeAreaProvider>
  );
}
