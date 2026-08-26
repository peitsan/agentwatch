// AgentWatch iOS — v0.1 α scaffold — see RFC 001 §7.2
//
// KeychainStore.swift
// OS Keychain 封装：存私钥 / peer 公钥。
// v0.1 α：API 完整，函数体 fatalError。

import Foundation
import Security

struct KeychainStore {

    enum KeychainError: Error, LocalizedError {
        case unhandled(OSStatus)
        case dataCorrupt
        case notFound

        var errorDescription: String? {
            switch self {
            case .unhandled(let s): return "Keychain unhandled OSStatus=\(s)"
            case .dataCorrupt:      return "Keychain data corrupt"
            case .notFound:         return "Keychain item not found"
            }
        }
    }

    let service: String

    init(service: String = "dev.agentwatch.app") {
        self.service = service
    }

    /// 写入 Data。
    func set(_ data: Data, for account: String) throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 读取 Data。
    func get(_ account: String) throws -> Data {
        fatalError("not implemented in v0.1 α")
    }

    /// 删除条目。
    func remove(_ account: String) throws {
        fatalError("not implemented in v0.1 α")
    }

    /// 批量清理（unpair 时使用）。
    func removeAll() throws {
        fatalError("not implemented in v0.1 α")
    }
}
