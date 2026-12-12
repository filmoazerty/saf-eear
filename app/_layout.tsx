import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  return <><StatusBar style="light" backgroundColor="#0b1018"/><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#0b1018" } }}/></>;
}
