// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// RelayClient.kt
// OkHttp WebSocket，自动重连。

package dev.agentwatch.app.core.networking

import dev.agentwatch.app.shared.MessageEnvelope
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit

class RelayClient(
    private val baseUrl: String = "wss://relay.agentwatch.dev"
) {

    enum class State { Idle, Connecting, Connected, Disconnected, Failed }

    sealed class ClientError(message: String) : RuntimeException(message) {
        data object NotConnected : ClientError("WebSocket not connected")
        data object Encoding : ClientError("Encode envelope failed")
        data object Decoding : ClientError("Decode envelope failed")
        data class ServerError(val code: Int) : ClientError("Server error: $code")
    }

    private val client: OkHttpClient = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private var socket: WebSocket? = null
    private var reconnectAttempt: Int = 0
    private var state: State = State.Idle

    suspend fun connect(headers: Map<String, String> = emptyMap()): Result<Unit> {
        TODO("not implemented in v0.1 α")
    }

    fun disconnect() {
        socket?.close(1000, "client disconnect")
        socket = null
        state = State.Disconnected
    }

    suspend fun send(envelope: MessageEnvelope): Result<Unit> {
        TODO("not implemented in v0.1 α")
    }

    fun receive(): kotlinx.coroutines.flow.Flow<MessageEnvelope> {
        TODO("not implemented in v0.1 α")
    }

    private fun scheduleReconnect() {
        // v0.2 真实实现：指数退避（1s, 2s, 4s, 8s, 16s, 30s max）
        TODO("not implemented in v0.1 α")
    }

    private fun buildRequest(headers: Map<String, String>): Request {
        val builder = Request.Builder().url(baseUrl)
        headers.forEach { (k, v) -> builder.addHeader(k, v) }
        return builder.build()
    }

    @Suppress("unused")
    private fun listener() = object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: okhttp3.Response) { /* no-op */ }
        override fun onMessage(webSocket: WebSocket, text: String) { /* no-op */ }
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: okhttp3.Response?) { /* no-op */ }
    }
}
