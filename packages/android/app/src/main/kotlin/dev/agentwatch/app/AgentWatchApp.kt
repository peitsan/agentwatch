// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// AgentWatchApp.kt
// Application 子类。v0.1 α 仅声明，无任何初始化逻辑。
// v0.2+ 在 onCreate 注入 Koin/Hilt 容器、Tink 注册等。

package dev.agentwatch.app

import android.app.Application

class AgentWatchApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // v0.1 α 占位：DI 容器、Tink 注册、FCM 通道建立都留到 v0.2。
    }
}
