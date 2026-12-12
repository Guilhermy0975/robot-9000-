package expo.modules.guizhreishield

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/**
 * Guarda no aparelho (SharedPreferences) tudo o que os serviços de bloqueio
 * precisam para funcionar mesmo com o app fechado e sem internet:
 *  - configuração sincronizada do servidor (limites, listas, blindagem)
 *  - eventos recentes (para as janelas de tempo do motor)
 *  - eventos pendentes de envio ao servidor
 *  - contadores locais
 */
class ShieldStore(context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("guizhrei_shield", Context.MODE_PRIVATE)

  companion object {
    /** Um só lock para a ligação e a notificação não gravarem ao mesmo tempo. */
    val LOCK = Any()
    private const val RECENT_KEEP_MS = 30 * 60_000L
    private const val RECENT_MAX = 300
    private const val PENDING_MAX = 500
  }

  // ---------------- Configuração ----------------

  /** Salva o JSON enviado pelo app em syncConfig(). */
  fun saveConfigJson(json: String) {
    JSONObject(json) // valida antes de salvar; lança exceção se for inválido
    prefs.edit().putString("config", json).apply()
  }

  private fun configJson(): JSONObject =
    prefs.getString("config", null)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject()

  /** Proteção ligada no aparelho (o usuário pode pausar pelo app). */
  fun isEnabled(): Boolean = configJson().optBoolean("enabled", true)
  fun blockCalls(): Boolean = configJson().optBoolean("blockCalls", true)
  fun silenceSms(): Boolean = configJson().optBoolean("silenceSms", true)
  fun trustContacts(): Boolean = configJson().optBoolean("trustContacts", true)
  fun hasConfig(): Boolean = prefs.contains("config")

  fun engineConfig(): EngineConfig {
    val c = configJson()
    val serverTemp = c.optLongOrNull("tempBlockUntil")
    val localTemp = prefs.getLong("localTempBlockUntil", 0L).takeIf { it > 0 }
    return EngineConfig(
      otpLimit = c.optInt("otpLimit", 3),
      otpWindowSec = c.optInt("otpWindowSec", 60),
      senderLimit = c.optInt("senderLimit", 5),
      senderWindowSec = c.optInt("senderWindowSec", 120),
      tempBlockMinutes = c.optInt("tempBlockMinutes", 15),
      blockHighRisk = c.optBoolean("blockHighRisk", true),
      extraPrefixes = c.optStringList("extraPrefixes"),
      shieldUntil = c.optLongOrNull("shieldUntil"),
      tempBlockUntil = listOfNotNull(serverTemp, localTemp).maxOrNull(),
      whitelist = c.optStringList("whitelist").toSet(),
      blocked = c.optStringList("blocked").toSet(),
    )
  }

  fun setLocalTempBlock(until: Long) {
    prefs.edit().putLong("localTempBlockUntil", until).apply()
  }

  // ---------------- Eventos recentes ----------------

  fun recent(now: Long): List<RecentEvent> {
    val arr = readArray("recent")
    return (0 until arr.length()).mapNotNull { i ->
      val o = arr.optJSONObject(i) ?: return@mapNotNull null
      RecentEvent(o.optString("type"), o.optString("sender"), o.optBoolean("isOtp"), o.optLong("createdAt"))
    }.filter { it.createdAt > now - RECENT_KEEP_MS }
  }

  fun addRecent(event: RecentEvent, now: Long) {
    val kept = recent(now).takeLast(RECENT_MAX - 1) + event
    val arr = JSONArray()
    kept.forEach {
      arr.put(JSONObject().put("type", it.type).put("sender", it.sender).put("isOtp", it.isOtp).put("createdAt", it.createdAt))
    }
    prefs.edit().putString("recent", arr.toString()).apply()
  }

  // ---------------- Pendentes de envio ----------------

  fun addPending(incoming: Incoming, decision: Decision) {
    val arr = readArray("pending")
    val event = JSONObject()
      .put("localId", UUID.randomUUID().toString())
      .put("type", incoming.type)
      .put("sender", incoming.sender)
      .put("body", SpamEngine.maskCodes(incoming.body) ?: JSONObject.NULL)
      .put("isOtp", decision.isOtp)
      .put("action", decision.action)
      .put("rule", decision.rule ?: JSONObject.NULL)
      .put("reason", decision.reason)
      .put("alert", decision.alert)
      .put("createdAt", incoming.receivedAt)
    arr.put(event)
    // Se o app ficar muito tempo sem abrir, descarta os mais antigos
    val trimmed = JSONArray()
    val start = maxOf(0, arr.length() - PENDING_MAX)
    for (i in start until arr.length()) trimmed.put(arr.get(i))
    prefs.edit().putString("pending", trimmed.toString()).apply()
  }

  fun pendingJson(): String = readArray("pending").toString()

  /** Remove do aparelho os eventos que o servidor já recebeu. */
  fun ackPending(ids: Collection<String>) {
    val idSet = ids.toSet()
    val arr = readArray("pending")
    val left = JSONArray()
    for (i in 0 until arr.length()) {
      val o = arr.optJSONObject(i) ?: continue
      if (o.optString("localId") !in idSet) left.put(o)
    }
    prefs.edit().putString("pending", left.toString()).apply()
  }

  // ---------------- Contadores ----------------

  fun increment(key: String) {
    prefs.edit().putInt(key, prefs.getInt(key, 0) + 1).apply()
  }

  fun counter(key: String): Int = prefs.getInt(key, 0)

  // ---------------- Utilidades ----------------

  private fun readArray(key: String): JSONArray =
    prefs.getString(key, null)?.let { runCatching { JSONArray(it) }.getOrNull() } ?: JSONArray()
}

private fun JSONObject.optLongOrNull(key: String): Long? =
  if (has(key) && !isNull(key)) optLong(key).takeIf { it > 0 } else null

private fun JSONObject.optStringList(key: String): List<String> {
  val arr = optJSONArray(key) ?: return emptyList()
  return (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
}
