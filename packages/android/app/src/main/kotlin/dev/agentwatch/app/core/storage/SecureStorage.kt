// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// SecureStorage.kt
// 高层封装：包络 / 解包密钥材料。

package dev.agentwatch.app.core.storage

import dev.agentwatch.app.core.crypto.KeystoreManager
import com.google.crypto.tink.KeysetHandle

class SecureStorage(
    private val keystore: KeystoreManager = KeystoreManager()
) {

    sealed class StoreError(message: String) : RuntimeException(message) {
        data object InvalidKeyType : StoreError("Invalid key type for slot")
    }

    fun storeIdentityPrivateKey(key: KeysetHandle) {
        TODO("not implemented in v0.1 α")
    }

    fun loadIdentityPrivateKey(): KeysetHandle {
        TODO("not implemented in v0.1 α")
    }

    fun storePeerPublicKey(key: KeysetHandle) {
        TODO("not implemented in v0.1 α")
    }

    fun loadPeerPublicKey(): KeysetHandle {
        TODO("not implemented in v0.1 α")
    }

    fun storeSessionKey(key: ByteArray) {
        TODO("not implemented in v0.1 α")
    }

    fun loadSessionKey(): ByteArray {
        TODO("not implemented in v0.1 α")
    }

    fun wipe() {
        KeystoreManager.Slot.values().forEach { slot ->
            runCatching { keystore.remove(slot.raw) }
        }
    }
}
