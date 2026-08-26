// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// PairingViewModel.kt
// 配对状态机。v0.1 α 仅签名 + 占位。

package dev.agentwatch.app.ui.pairing

import androidx.lifecycle.ViewModel
import dev.agentwatch.app.core.crypto.PairingManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

sealed interface PairingState {
    data object Idle : PairingState
    data object Scanning : PairingState
    data object Verifying : PairingState
    data object Paired : PairingState
    data class Failed(val reason: String) : PairingState
}

class PairingViewModel(
    private val pairingManager: PairingManager = PairingManager()
) : ViewModel() {

    private val _state = MutableStateFlow<PairingState>(PairingState.Idle)
    val state: StateFlow<PairingState> = _state.asStateFlow()

    private val _sasDigits = MutableStateFlow(List(6) { "" })
    val sasDigits: List<String> get() = _sasDigits.value

    fun onDigitChanged(index: Int, value: String) {
        val sanitized = value.filter { it.isDigit() }.take(1)
        val newList = _sasDigits.value.toMutableList()
        newList[index] = sanitized
        _sasDigits.value = newList
    }

    fun verify() {
        _state.value = PairingState.Verifying
        // v0.1 α：调用 PairingManager 走真实密码学。
        // 当前为占位：
        _state.value = PairingState.Failed("not implemented in v0.1 α")
    }

    fun reset() {
        _sasDigits.value = List(6) { "" }
        _state.value = PairingState.Idle
        pairingManager.reset()
    }
}
