// AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
//
// FcmService.kt
// FirebaseMessagingService 子类。v0.1 α 仅占位。

package dev.agentwatch.app.core.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import dev.agentwatch.app.R

class FcmService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        // v0.2: 把 token 通过 RelayClient 发回 daemon
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        // v0.1 α 占位：仅在系统通知栏显示一行
        showNotification(
            title = message.notification?.title ?: "AgentWatch",
            body = message.notification?.body ?: message.data.toString()
        )
    }

    private fun showNotification(title: String, body: String) {
        ensureChannel()
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notif = androidx.core.app.NotificationCompat.Builder(this, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .build()
        nm.notify(System.currentTimeMillis().toInt(), notif)
    }

    private val channelId: String get() = getString(R.string.default_notification_channel_id)

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(channelId) == null) {
                val channel = NotificationChannel(
                    channelId,
                    "AgentWatch",
                    NotificationManager.IMPORTANCE_HIGH
                )
                nm.createNotificationChannel(channel)
            }
        }
    }
}
