// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// ApprovalViewModel.kt

package dev.agentwatch.app.ui.approval

import androidx.lifecycle.ViewModel
import dev.agentwatch.app.core.crypto.DecisionSigner
import dev.agentwatch.app.core.networking.RelayClient
import dev.agentwatch.app.shared.RiskTier
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class ApprovalResponse { Allow, Deny, AlwaysAllow }

data class ApprovalState(
    val agentName: String = "—",
    val command: String = "echo \"v0.1 α placeholder\"",
    val risk: RiskTier = RiskTier.Medium,
    val impact: String = "无文件变更。"
)

class ApprovalViewModel(
    private val relay: RelayClient = RelayClient(),
    private val signer: DecisionSigner = DecisionSigner()
) : ViewModel() {

    private val _state = MutableStateFlow(ApprovalState())
    val state: StateFlow<ApprovalState> = _state.asStateFlow()

    fun respond(response: ApprovalResponse) {
        // v0.1 α：调用 DecisionSigner 走 Ed25519，再由 RelayClient 回传
        // 当前占位：
        TODO("not implemented in v0.1 α")
    }
}
