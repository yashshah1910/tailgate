// index.js
import './polyfill'
// The background exit check is defined as the bundle loads: Android may run it with no screen open.
import './src/features/push/exit-watch'
import 'expo-router/entry'
