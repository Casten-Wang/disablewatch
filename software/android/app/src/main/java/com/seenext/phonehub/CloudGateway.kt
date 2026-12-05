package com.seenext.phonehub

import java.net.HttpURLConnection
import java.net.URL

/** 手机把画面和这句话交给云端 /infer。识别在云端调模型。 */
object CloudGateway {
    fun post(
        base: String,
        token: String,
        jpeg: ByteArray,
        spoken: String,
        mode: String,
        tofMm: String,
        sessionId: String,
    ): String {
        val boundary = "----seenextboundary"
        val conn = (URL(base.trimEnd('/') + "/infer").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 15000
            readTimeout = 120000
            setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            if (token.isNotEmpty()) setRequestProperty("X-App-Token", token)
        }
        conn.outputStream.use { out ->
            fun field(name: String, value: String) {
                out.write(
                    "--$boundary\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n$value\r\n"
                        .toByteArray(),
                )
            }
            out.write(
                "--$boundary\r\nContent-Disposition: form-data; name=\"image\"; filename=\"frame.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n"
                    .toByteArray(),
            )
            out.write(jpeg)
            out.write("\r\n".toByteArray())
            field("spoken_text", spoken)
            field("mode", mode)
            field("client", "phone")
            field("session_id", sessionId)
            if (tofMm.isNotEmpty()) field("tof_mm", tofMm)
            out.write("--$boundary--\r\n".toByteArray())
        }
        val code = conn.responseCode
        val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()
            ?.use { it.readText() }
            .orEmpty()
        if (code == 429) return ""
        if (code !in 200..299) {
            throw IllegalStateException(text.lineSequence().firstOrNull()?.take(80) ?: "云端 $code")
        }
        return text
    }
}
