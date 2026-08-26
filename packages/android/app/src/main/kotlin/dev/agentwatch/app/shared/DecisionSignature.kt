// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// DecisionSignature.kt

package dev.agentwatch.app.shared

import kotlinx.serialization.Serializable

@Serializable
data class DecisionSignature(
    val decisionId: String,
    val response: String,
    val signedAt: Long,
    val signature: ByteArray,
    val signerPubKey: ByteArray
) {
    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is DecisionSignature) return false
        return decisionId == other.decisionId &&
            response == other.response &&
            signedAt == other.signedAt &&
            signature.contentEquals(other.signature) &&
            signerPubKey.contentEquals(other.signerPubKey)
    }

    override fun hashCode(): Int {
        var result = decisionId.hashCode()
        result = 31 * result + response.hashCode()
        result = 31 * result + signedAt.hashCode()
        result = 31 * result + signature.contentHashCode()
        result = 31 * result + signerPubKey.contentHashCode()
        return result
    }
}
