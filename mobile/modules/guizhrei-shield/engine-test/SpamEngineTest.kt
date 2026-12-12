// Testes do motor Kotlin. Rodam fora do Android:
//   kotlinc SpamEngine.kt SpamEngineTest.kt -include-runtime -d test.jar && java -jar test.jar
// (ou pelo script modules/guizhrei-shield/test-engine.sh)
import expo.modules.guizhreishield.*

private var passed = 0
private var failed = 0

private fun check(name: String, condition: Boolean) {
  if (condition) { passed++; println("ok   $name") } else { failed++; println("FALHOU $name") }
}

private const val NOW = 1_800_000_000_000L
private fun otp(sender: String) = Incoming("sms", sender, "Seu código de verificação é 123456", NOW)
private fun sms(sender: String) = Incoming("sms", sender, "oi", NOW)
private fun pastOtp(sender: String, secAgo: Int) = RecentEvent("sms", sender, true, NOW - secAgo * 1000L)
private fun pastMsg(sender: String, secAgo: Int) = RecentEvent("sms", sender, false, NOW - secAgo * 1000L)

fun main() {
  val cfg = EngineConfig()

  check("reconhece OTP", SpamEngine.isOtpMessage("Seu código de verificação é 482913"))
  check("reconhece OTP em inglês", SpamEngine.isOtpMessage("Your verification code is 1234"))
  check("mensagem comum não é OTP", !SpamEngine.isOtpMessage("Chego às 19h"))
  check("palavra sem número não é OTP", !SpamEngine.isOtpMessage("Seu código chegou"))

  check("prefixo +225 é de risco", SpamEngine.matchHighRiskPrefix("+22507123456") == "+225")
  check("Brasil não é de risco", SpamEngine.matchHighRiskPrefix("+5511999990000") == null)

  // Regra OTP
  check("3 OTP em 60s passam",
    !SpamEngine.analyze(otp("C"), cfg, listOf(pastOtp("A", 30), pastOtp("B", 20))).blocked)
  val burst = SpamEngine.analyze(otp("D"), cfg, listOf(pastOtp("A", 40), pastOtp("B", 30), pastOtp("C", 10)))
  check("4º OTP em 60s bloqueia", burst.rule == "otp_rate" && burst.alert)
  check("ataque cria bloqueio de 15 min", burst.tempBlockUntil == NOW + 15 * 60_000L)
  check("OTP fora da janela não conta",
    !SpamEngine.analyze(otp("D"), cfg, listOf(pastOtp("A", 61), pastOtp("B", 90), pastOtp("C", 10))).blocked)

  // Regra remetentes
  val five = listOf("A", "B", "C", "D", "E").mapIndexed { i, s -> pastMsg(s, 100 - i * 10) }
  check("6º remetente em 2 min bloqueia", SpamEngine.analyze(sms("F"), cfg, five).rule == "sender_burst")
  check("contatos da agenda não contam",
    !SpamEngine.analyze(sms("F"), cfg, five) { it == "A" || it == "B" }.blocked)

  // Prioridades
  check("whitelist vence a blindagem",
    !SpamEngine.analyze(sms("+5511988887777"), cfg.copy(whitelist = setOf("+5511988887777"), shieldUntil = NOW + 1000), emptyList()).blocked)
  check("contato da agenda passa na blindagem",
    !SpamEngine.analyze(sms("+5511988887777"), cfg.copy(shieldUntil = NOW + 1000), emptyList()) { true }.blocked)
  check("blindagem bloqueia desconhecido",
    SpamEngine.analyze(sms("LOJA"), cfg.copy(shieldUntil = NOW + 1000), emptyList()).rule == "shield")
  check("blindagem vencida não bloqueia",
    !SpamEngine.analyze(sms("LOJA"), cfg.copy(shieldUntil = NOW - 1000), emptyList()).blocked)
  check("bloqueio manual",
    SpamEngine.analyze(sms("+5511912345678"), cfg.copy(blocked = setOf("+5511912345678")), emptyList()).rule == "manual_block")
  check("ligação de +225 bloqueada",
    SpamEngine.analyze(Incoming("call", "+22507123456", null, NOW), cfg, emptyList()).rule == "high_risk_prefix")
  check("máscara esconde código", SpamEngine.maskCodes("Código 482913") == "Código ••••••")

  println("\n$passed passaram, $failed falharam")
  if (failed > 0) kotlin.system.exitProcess(1)
}
