// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// RiskTier.kt
// 风险等级枚举，跨端共享序列化。

package dev.agentwatch.app.shared

import kotlinx.serialization.Serializable

@Serializable
enum class RiskTier {
    Low, Medium, High, Critical;

    val displayName: String
        get() = when (this) {
            Low -> "Low"
            Medium -> "Medium"
            High -> "High"
            Critical -> "Critical"
        }
}
