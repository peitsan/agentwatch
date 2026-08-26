// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// SessionViewModel.kt

package dev.agentwatch.app.ui.session

import androidx.lifecycle.ViewModel
import dev.agentwatch.app.core.networking.RelayClient
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class SessionViewModel(
    private val relay: RelayClient = RelayClient()
) : ViewModel() {

    private val _lines = MutableStateFlow<List<String>>(emptyList())
    val lines: StateFlow<List<String>> = _lines.asStateFlow()

    private val _input = MutableStateFlow("")
    val input: String get() = _input.value

    fun onInputChanged(value: String) {
        _input.value = value
    }

    fun send() {
        val text = _input.value.trim()
        if (text.isEmpty()) return
        _lines.value = _lines.value + "> $text" + "echo: $text (not implemented in v0.1 α)"
        _input.value = ""
    }
}
