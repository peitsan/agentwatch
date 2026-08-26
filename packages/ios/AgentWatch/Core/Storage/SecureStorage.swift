// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// SecureStorage.swift
// 高层封装：包络 / 解包密钥材料，落 keychain。
// v0.1 α：API 完整，函数体 fatalError。

import Foundation
import CryptoKit

struct SecureStorage {

    enum StoreError: Error, LocalizedError {
        case invalidKeyType

        var errorDescription: String? {
            switch self {
            case .invalidKeyType: return "Invalid key type for slot"
            }
        }
    }

    /// keychain slot 命名空间
    enum Slot: String, CaseIterable {
        case identityPrivKey   = "identity.priv"
        case identityPubKey    = "identity.pub"
        case decisionSigningKey = "decision.signing.priv"
        case peerPubKey        = "peer.pub"
        case sharedSessionKey  = "session.key"
    }

    let keychain: KeychainStore

    init(keychain: KeychainStore = KeychainStore()) {
        self.keychain = keychain
    }

    /// 存 X25519 私钥。
    func storeIdentityPrivateKey(_ key: X25519.KeyAgreement.PrivateKey) throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 取 X25519 私钥。
    func loadIdentityPrivateKey() throws -> X25519.KeyAgreement.PrivateKey {
        fatalError("not implemented in v0.1 α")
    }

    /// 存远端公钥。
    func storePeerPublicKey(_ key: X25519.KeyAgreement.PublicKey) throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 取远端公钥。
    func loadPeerPublicKey() throws -> X25519.KeyAgreement.PublicKey {
        fatalError("not implemented in v0.1 α")
    }

    /// 存当前 session 对称密钥。
    func storeSessionKey(_ key: SymmetricKey) throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 取当前 session 对称密钥。
    func loadSessionKey() throws -> SymmetricKey {
        fatalError("not implemented in v0.1 α")
    }

    /// 设备级全清（unpair）。
    func wipe() throws {
        for slot in Slot.allCases {
            try? keychain.remove(slot.rawValue)
        }
    }
}
