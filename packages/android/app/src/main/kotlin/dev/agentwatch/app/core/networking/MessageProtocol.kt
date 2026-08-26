// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// MessageProtocol.kt
// 与 daemon 端 src/shared/protocol.ts 同步的编解码。

package dev.agentwatch.app.core.networking

import dev.agentwatch.app.shared.MessageEnvelope
import kotlinx.serialization.json.Json

object MessageProtocol {

    sealed class CodingError(message: String) : RuntimeException(message) {
        data object InvalidJSON : CodingError("Invalid JSON")
        data class UnsupportedKind(val kind: String) : CodingError("Unsupported kind: $kind")
        data object VersionMismatch : CodingError("Protocol version mismatch")
    }

    const val currentVersion: Int = 1

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        classDiscriminator = "type"
    }

    fun encode(envelope: MessageEnvelope): ByteArray {
        TODO("not implemented in v0.1 α")
    }

    fun decode(data: ByteArray): MessageEnvelope {
        TODO("not implemented in v0.1 α")
    }

    fun validate(version: Int) {
        require(version == currentVersion) { CodingError.VersionMismatch.message }
    }
}
