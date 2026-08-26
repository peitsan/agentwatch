// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// CryptoEngine.swift
// 统一封装 CryptoKit 三大原语：
//   - X25519 ECDH（curve25519）         -> SharedSecret
//   - ChaCha20-Poly1305 AEAD（ChaChaPoly.seal/open）
//   - Ed25519 签名 / 验签
//
// v0.1 α：函数签名完整，函数体 fatalError。
// 真实实现时直接调用 CryptoKit 系统 API，不再引入第三方依赖。

import Foundation
import CryptoKit

enum CryptoError: Error, LocalizedError, Equatable {
    case invalidKey
    case decryptFailed
    case signFailed
    case verifyFailed

    var errorDescription: String? {
        switch self {
        case .invalidKey:    return "Invalid key material"
        case .decryptFailed: return "Decryption failed"
        case .signFailed:    return "Signing failed"
        case .verifyFailed:  return "Signature verification failed"
        }
    }
}

enum CryptoEngine {

    // MARK: - Identity

    /// 生成本设备的 X25519 长期身份密钥对（每设备一对）。
    static func generateIdentityKeyPair() throws -> X25519KeyPair {
        fatalError("not implemented in v0.1 α")
    }

    /// 从 raw bytes 还原公钥（接收 peer 的 32 字节 X25519 公钥）。
    static func loadPublicKey(rawRepresentation: Data) throws -> X25519.KeyAgreement.PublicKey {
        fatalError("not implemented in v0.1 α")
    }

    // MARK: - ECDH

    /// Curve25519 ECDH：用本端私钥 + 远端公钥 -> SharedSecret。
    static func ecdh(
        privateKey: X25519.KeyAgreement.PrivateKey,
        remotePublicKey: X25519.KeyAgreement.PublicKey
    ) throws -> SharedSecret {
        fatalError("not implemented in v0.1 α")
    }

    /// 由 SharedSecret 派生对称密钥（HKDF-SHA256，info=context 字符串）。
    static func deriveSessionKey(
        secret: SharedSecret,
        salt: Data,
        info: Data
    ) -> SymmetricKey {
        fatalError("not implemented in v0.1 α")
    }

    // MARK: - AEAD

    /// ChaCha20-Poly1305 加密：返回 nonce || ciphertext || tag。
    static func seal(
        _ plaintext: Data,
        key: SymmetricKey,
        associatedData: Data = Data()
    ) throws -> Data {
        fatalError("not implemented in v0.1 α")
    }

    /// ChaCha20-Poly1305 解密。
    static func open(
        _ ciphertext: Data,
        key: SymmetricKey,
        associatedData: Data = Data()
    ) throws -> Data {
        fatalError("not implemented in v0.1 α")
    }

    // MARK: - Ed25519

    /// 生成 Ed25519 签名密钥对（用于审批签名）。
    static func generateSigningKeyPair() throws -> Ed25519KeyPair {
        fatalError("not implemented in v0.1 α")
    }

    /// Ed25519 签名：返回 64 字节签名。
    static func sign(_ data: Data, privateKey: Curve25519.Signing.PrivateKey) throws -> Data {
        fatalError("not implemented in v0.1 α")
    }

    /// Ed25519 验签。
    static func verify(
        _ signature: Data,
        data: Data,
        publicKey: Curve25519.Signing.PublicKey
    ) throws -> Bool {
        fatalError("not implemented in v0.1 α")
    }
}

/// 包装 X25519 长期密钥对。
struct X25519KeyPair: Sendable {
    let privateKey: X25519.KeyAgreement.PrivateKey
    var publicKey: X25519.KeyAgreement.PublicKey { privateKey.publicKey }
}

/// 包装 Ed25519 签名密钥对。
struct Ed25519KeyPair: Sendable {
    let privateKey: Curve25519.Signing.PrivateKey
    var publicKey: Curve25519.Signing.PublicKey { privateKey.publicKey }
}
