// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// PairingManager.kt

package dev.agentwatch.app.core.crypto

import com.google.crypto.tink.KeysetHandle

data class PairingOffer(
    val sessionId: String,
    val daemonPubKey: String,        // base64url
    val daemonSigningPubKey: String, // base64url
    val hostName: String,
    val expiresAt: Long
)

class PairingManager {
    private var currentOffer: PairingOffer? = null
    private var ephemeralPriv: KeysetHandle? = null
    private var sharedSecret: ByteArray? = null

    suspend fun ingestOfferPayload(payload: String): Result<Unit> {
        TODO("not implemented in v0.1 α")
    }

    suspend fun confirmSAS(sas: String): Result<Unit> {
        TODO("not implemented in v0.1 α")
    }

    fun deriveSAS(sharedSecret: ByteArray, info: ByteArray): String {
        TODO("not implemented in v0.1 α")
    }

    fun reset() {
        currentOffer = null
        ephemeralPriv = null
        sharedSecret = null
    }
}
