package expo.modules.guizhreishield

import java.text.Normalizer

// =============================================================================
// Motor de detecção no aparelho (versão Kotlin do backend/src/services/spamEngine.js)
// =============================================================================
// Roda dentro do Android, sem internet, porque a decisão de bloquear uma
// ligação precisa sair em poucos segundos. Código Kotlin puro (sem APIs do
// Android), por isso dá para testar fora do celular.
//
// Ordem de decisão (a primeira que casar vence):
//   1. Contato confiável (whitelist do app ou agenda do celular) → permite
//   2. Bloqueio manual                → bloqueia
//   3. Modo Blindagem                 → bloqueia desconhecidos
//   4. Bloqueio temporário ativo      → bloqueia desconhecidos
//   5. Prefixo internacional de risco → bloqueia
//   6. Rate limit de OTP              → alerta + bloqueio temporário
//   7. Remetentes em massa            → alerta + bloqueio temporário
// =============================================================================

/** Configuração sincronizada do servidor (via app) para o aparelho. */
data class EngineConfig(
  val otpLimit: Int = 3,
  val otpWindowSec: Int = 60,
  val senderLimit: Int = 5,
  val senderWindowSec: Int = 120,
  val tempBlockMinutes: Int = 15,
  val blockHighRisk: Boolean = true,
  val extraPrefixes: List<String> = emptyList(),
  val shieldUntil: Long? = null,
  val tempBlockUntil: Long? = null,
  val whitelist: Set<String> = emptySet(),
  val blocked: Set<String> = emptySet(),
)

/** Contato recebido antes (permitido ou bloqueado), usado nas janelas de tempo. */
data class RecentEvent(
  val type: String,
  val sender: String,
  val isOtp: Boolean,
  val createdAt: Long,
)

/** SMS ou ligação que acabou de chegar. */
data class Incoming(
  val type: String, // "sms" | "call"
  val sender: String,
  val body: String?,
  val receivedAt: Long,
)

data class Decision(
  val action: String, // "allowed" | "blocked"
  val rule: String?,
  val reason: String,
  val alert: Boolean = false,
  val isOtp: Boolean = false,
  val tempBlockUntil: Long? = null,
) {
  val blocked: Boolean get() = action == "blocked"
}

object SpamEngine {
  /** Prefixos com histórico de golpe da ligação perdida (wangiri) e SMS em massa. */
  val HIGH_RISK_PREFIXES = listOf(
    "+216", "+222", "+223", "+225", "+232", "+233", "+234", "+237",
    "+243", "+252", "+371", "+375", "+381", "+870", "+881", "+882", "+883",
  )

  private val OTP_KEYWORDS = listOf(
    "codigo", "code", "verificacao", "verification", "verify", "otp", "token",
    "senha", "pin", "confirmacao", "confirmation", "autenticacao", "acesso",
    "nao compartilhe", "do not share", "valido por", "expira",
  )

  private val CODE_REGEX = Regex("""(?:^|\D)(\d{4,8}|\d{3}[- ]\d{3})(?:\D|$)""")
  private val ACCENTS = Regex("""\p{Mn}+""")

  /** Remove acentos e passa para minúsculas. */
  fun simplify(text: String?): String =
    Normalizer.normalize(text ?: "", Normalizer.Form.NFD).replace(ACCENTS, "").lowercase()

  /** SMS com um código de 4 a 8 dígitos E uma palavra típica de verificação. */
  fun isOtpMessage(body: String?): Boolean {
    val text = simplify(body)
    if (text.isBlank()) return false
    return CODE_REGEX.containsMatchIn(text) && OTP_KEYWORDS.any { text.contains(it) }
  }

  fun matchHighRiskPrefix(sender: String, extra: List<String> = emptyList()): String? {
    if (!sender.startsWith("+")) return null
    return (HIGH_RISK_PREFIXES + extra).sortedByDescending { it.length }.firstOrNull { sender.startsWith(it) }
  }

  /**
   * @param isContact diz se o remetente está na agenda do celular (o serviço
   *                  consulta o ContactsContract; nos testes é sempre false).
   */
  fun analyze(
    message: Incoming,
    config: EngineConfig,
    recent: List<RecentEvent>,
    isContact: (String) -> Boolean = { false },
  ): Decision {
    val now = message.receivedAt
    val isOtp = message.type == "sms" && isOtpMessage(message.body)
    val trusted = { s: String -> s in config.whitelist || isContact(s) }

    fun result(action: String, rule: String?, reason: String, alert: Boolean = false, until: Long? = null) =
      Decision(action, rule, reason, alert, isOtp, until)

    // 1. Confiável sempre passa
    if (trusted(message.sender)) return result("allowed", "whitelist", "Contato confiável")

    // 2. Bloqueio manual
    if (message.sender in config.blocked) return result("blocked", "manual_block", "Número bloqueado por você")

    // 3. Modo Blindagem
    config.shieldUntil?.let {
      if (it > now) return result("blocked", "shield", "Modo Blindagem ativo: só contatos confiáveis passam")
    }

    // 4. Bloqueio temporário por ataque recente
    config.tempBlockUntil?.let {
      if (it > now) return result("blocked", "temp_block", "Bloqueio automático após ataque de multi-spam")
    }

    // 5. Prefixo de risco
    if (config.blockHighRisk) {
      matchHighRiskPrefix(message.sender, config.extraPrefixes)?.let {
        return result("blocked", "high_risk_prefix", "Prefixo internacional de alto risco ($it)")
      }
    }

    val tempUntil = now + config.tempBlockMinutes * 60_000L

    // 6. Rate limit de OTP (conta o atual)
    if (isOtp) {
      val since = now - config.otpWindowSec * 1000L
      val count = recent.count { it.isOtp && it.createdAt > since } + 1
      if (count > config.otpLimit) {
        return result(
          "blocked", "otp_rate",
          "$count códigos de verificação em ${config.otpWindowSec}s (limite ${config.otpLimit})",
          alert = true, until = tempUntil,
        )
      }
    }

    // 7. Muitos remetentes desconhecidos diferentes
    run {
      val since = now - config.senderWindowSec * 1000L
      val senders = recent
        .filter { it.createdAt > since }
        .map { it.sender }
        .filterNot(trusted)
        .toMutableSet()
      senders.add(message.sender)
      if (senders.size > config.senderLimit) {
        return result(
          "blocked", "sender_burst",
          "${senders.size} remetentes diferentes em ${config.senderWindowSec}s (limite ${config.senderLimit})",
          alert = true, until = tempUntil,
        )
      }
    }

    return result("allowed", null, "Nenhum padrão de ataque detectado")
  }

  /** Esconde códigos numéricos antes de enviar o texto ao servidor (privacidade). */
  fun maskCodes(body: String?): String? =
    body?.replace(Regex("""\d{3,}""")) { "•".repeat(it.value.length) }?.take(160)
}
