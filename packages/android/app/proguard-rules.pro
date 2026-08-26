# AgentWatch Android — v0.1 α scaffold — see RFC 001 §7.3
#
# proguard-rules.pro
# v0.1 α 默认规则集，后续 release 构建时根据 Tink / OkHttp / kotlinx-serialization
# 实际需要补充 keep 规则。

# 默认 Android 规则
-keepattributes *Annotation*
-keepattributes Signature
-keepattributes Exceptions
-keepattributes InnerClasses
-keepattributes EnclosingMethod

# kotlinx-serialization
-keepattributes RuntimeVisibleAnnotations
-keepclassmembers class **$$serializer { *; }
-keepclasseswithmembers class * {
    kotlinx.serialization.KSerializer serializer(...);
}

# Tink
-keep class com.google.crypto.tink.** { *; }
-dontwarn com.google.crypto.tink.**

# OkHttp / Okio
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
