// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// MessageEnvelope.kt
// 跨端共享的 wire 协议 envelope。结构与 daemon src/shared/protocol.ts 对齐。

package dev.agentwatch.app.shared

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonClassDiscriminator

@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@JsonClassDiscriminator("type")
@Serializable
sealed class EnvelopePayload {
    @Serializable
    @SerialName("hello")
    data class Hello(val payload: HelloPayload) : EnvelopePayload()

    @Serializable
    @SerialName("offer")
    data class Offer(val payload: PairingOfferPayload) : EnvelopePayload()

    @Serializable
    @SerialName("pairConfirm")
    data class PairConfirm(val payload: PairConfirmPayload) : EnvelopePayload()

    @Serializable
    @SerialName("sessionEvent")
    data class SessionEvent(val payload: SessionEventPayload) : EnvelopePayload()

    @Serializable
    @SerialName("approvalRequest")
    data class ApprovalRequest(val payload: ApprovalRequestPayload) : EnvelopePayload()

    @Serializable
    @SerialName("approvalResponse")
    data class ApprovalResponse(val payload: ApprovalResponsePayload) : EnvelopePayload()

    @Serializable
    @SerialName("ping")
    data class Ping(val payload: PingPayload) : EnvelopePayload()

    @Serializable
    @SerialName("pong")
    data class Pong(val payload: PongPayload) : EnvelopePayload()

    @Serializable
    @SerialName("error")
    data class Err(val payload: ErrorPayload) : EnvelopePayload()
}

@Serializable
data class MessageEnvelope(
    val id: String,
    val kind: String,
    val sessionId: String? = null,
    val decisionId: String? = null,
    val version: Int = 1,
    val sentAt: Long,
    val payload: EnvelopePayload,
    val signature: String? = null
)

@Serializable
data class HelloPayload(
    val companionName: String,
    val companionVersion: String,
    val fcmToken: String? = null
)

@Serializable
data class PairingOfferPayload(
    val sessionId: String,
    val daemonPubKey: String,
    val daemonSigningPubKey: String,
    val hostName: String,
    val expiresAt: Long
)

@Serializable
data class PairConfirmPayload(
    val sessionId: String,
    val companionPubKey: String,
    val companionSigningPubKey: String,
    val sas: String
)

@Serializable
data class SessionEventPayload(
    val sessionId: String,
    val event: String,
    val data: String,
    val streamSeq: Long
)

@Serializable
data class ApprovalRequestPayload(
    val decisionId: String,
    val sessionId: String,
    val agentName: String,
    val command: String,
    val risk: RiskTier,
    val impact: String? = null,
    val requestedAt: Long
)

@Serializable
data class ApprovalResponsePayload(
    val decisionId: String,
    val response: String,
    val signedAt: Long,
    val signature: String,    // base64
    val signerPubKey: String  // base64
)

@Serializable
data class PingPayload(val nonce: String)

@Serializable
data class PongPayload(val nonce: String, val serverTime: Long)

@Serializable
data class ErrorPayload(val code: String, val message: String)
