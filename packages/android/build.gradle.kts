// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// build.gradle.kts (root)
// 仅声明 plugins；settings.gradle.kts 用 version catalog 风格控制版本。
// 不写 apply false：所有 plugin 都在 :app 的 build.gradle.kts 中 apply。

plugins {
    id("com.android.application")     version "8.7.0"
    id("org.jetbrains.kotlin.android") version "2.0.0"
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.0"
    id("org.jetbrains.kotlin.plugin.serialization") version "2.0.0"
}
