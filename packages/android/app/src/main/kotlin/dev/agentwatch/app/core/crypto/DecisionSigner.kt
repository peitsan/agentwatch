// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// DecisionSigner.kt

package dev.agentwatch.app.core.crypto

import dev.agentwatch.app.shared.DecisionSignature
import dev.agentwatch.app.ui.approval.ApprovalResponse
import com.google.crypto.tink.KeysetHandle

class DecisionSigner(
    private val keystore: KeystoreManager = KeystoreManager(),
    private val keyTag: String = "dev.agentwatch.decision.signing"
) {

    sealed class SignerError(message: String) : RuntimeException(message) {
        data object KeyMissing : SignerError("Signing key not found in keystore")
        data object KeystoreFailure : SignerError("Keystore operation failed")
        data object MalformedSignature : SignerError("Signature malformed")
    }

    fun sign(
        decisionId: String,
        response: ApprovalResponse,
        signedAt: Long = System.currentTimeMillis()
    ): DecisionSignature {
        TODO("not implemented in v0.1 α")
    }

    fun verify(signed: DecisionSignature): Boolean {
        TODO("not implemented in v0.1 α")
    }
}
