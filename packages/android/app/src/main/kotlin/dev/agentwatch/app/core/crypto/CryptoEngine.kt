// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// CryptoEngine.kt
// Tink 封装：X25519 ECDH + ChaCha20-Poly1305 + Ed25519。
// v0.1 α：API 完整，函数体 TODO()/error。

package dev.agentwatch.app.core.crypto

import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.KeysetHandle
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.shaded.protobuf.ByteString
import com.google.crypto.tink.signature.Ed25519PrivateKey
import com.google.crypto.tink.signature.SignatureConfig

sealed class CryptoError(message: String) : RuntimeException(message) {
    data object InvalidKey : CryptoError("Invalid key material")
    data object DecryptFailed : CryptoError("Decryption failed")
    data object SignFailed : CryptoError("Signing failed")
    data object VerifyFailed : CryptoError("Signature verification failed")
}

object CryptoEngine {

    init {
        // v0.2 真正用时再注册；v0.1 α 留 import 占位。
        AeadConfig.register()
        SignatureConfig.register()
    }

    // MARK: - Identity

    fun generateIdentityKeyPair(): KeysetHandle {
        TODO("not implemented in v0.1 α")
    }

    fun loadPublicKey(raw: ByteArray): KeysetHandle {
        TODO("not implemented in v0.1 α")
    }

    // MARK: - ECDH (X25519) -> HKDF -> SymmetricKey

    /**
     * 用本端 X25519 私钥 + 远端 X25519 公钥，导出 32 字节 AEAD 密钥。
     * Tink 的 HybridKeyTemplates.ECIES_X25519_HKDF_HPKE_CHACHA20_POLY1305
     * 走的就是这条路径；v0.2 再切。
     */
    fun ecdh(
        privateKey: KeysetHandle,
        remotePublicKey: KeysetHandle,
        salt: ByteArray,
        info: ByteArray
    ): ByteArray {
        TODO("not implemented in v0.1 α")
    }

    // MARK: - AEAD (ChaCha20-Poly1305)

    fun seal(plaintext: ByteArray, key: ByteArray, aad: ByteArray = ByteArray(0)): ByteArray {
        TODO("not implemented in v0.1 α")
    }

    fun open(ciphertext: ByteArray, key: ByteArray, aad: ByteArray = ByteArray(0)): ByteArray {
        TODO("not implemented in v0.1 α")
    }

    // MARK: - Ed25519

    fun generateSigningKeyPair(): KeysetHandle {
        KeyTemplates.get("ED25519")
        TODO("not implemented in v0.1 α")
    }

    fun sign(data: ByteArray, privateKey: KeysetHandle): ByteArray {
        TODO("not implemented in v0.1 α")
    }

    fun verify(signature: ByteArray, data: ByteArray, publicKey: KeysetHandle): Boolean {
        TODO("not implemented in v0.1 α")
    }
}
