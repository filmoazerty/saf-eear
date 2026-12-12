import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

export default function RootLayout() {
  return <SafeAreaProvider><StatusBar style="light" backgroundColor="#120c11"/><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#120c11" } }}/></SafeAreaProvider>;
}
