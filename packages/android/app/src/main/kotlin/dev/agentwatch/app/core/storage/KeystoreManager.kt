// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// KeystoreManager.kt
// Android Keystore 封装：存私钥 / peer 公钥。

package dev.agentwatch.app.core.crypto

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore

class KeystoreManager(
    private val provider: String = "AndroidKeyStore"
) {

    enum class Slot(val raw: String) {
        IdentityPrivKey("identity.priv"),
        IdentityPubKey("identity.pub"),
        DecisionSigningKey("decision.signing.priv"),
        PeerPubKey("peer.pub"),
        SharedSessionKey("session.key")
    }

    sealed class KeystoreError(message: String) : RuntimeException(message) {
        data class Unhandled(val code: Int) : KeystoreError("Keystore unhandled code=$code")
        data object DataCorrupt : KeystoreError("Keystore data corrupt")
        data object NotFound : KeystoreError("Keystore item not found")
    }

    private fun keystore(): KeyStore {
        val ks = KeyStore.getInstance(provider)
        ks.load(null)
        return ks
    }

    fun set(alias: String, data: ByteArray) {
        TODO("not implemented in v0.1 α")
    }

    fun get(alias: String): ByteArray {
        TODO("not implemented in v0.1 α")
    }

    fun remove(alias: String) {
        TODO("not implemented in v0.1 α")
    }

    fun removeAll() {
        TODO("not implemented in v0.1 α")
    }

    @Suppress("unused")
    private fun keyGenSpec(alias: String): KeyGenParameterSpec {
        return KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY or
                KeyProperties.PURPOSE_AGREE_KEY
        )
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setUserAuthenticationRequired(false)
            .build()
    }
}
