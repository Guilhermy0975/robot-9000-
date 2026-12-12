#!/usr/bin/env bash
# Setup inicial do Guizhrei (rode na pasta raiz do projeto: bash setup.sh)
set -euo pipefail

echo "==> Backend"
cd backend
npm install
[ -f .env ] || cp .env.example .env
# Gera segredos aleatórios no .env (só na primeira vez)
if grep -q "troque-este-segredo-por-um-valor" .env; then
  JWT=$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")
  HOOK=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
  sed -i.bak "s/^JWT_SECRET=.*/JWT_SECRET=$JWT/; s/^WEBHOOK_SECRET=.*/WEBHOOK_SECRET=$HOOK/" .env && rm -f .env.bak
fi
npm run migrate
npm run seed
npm test
cd ..

echo "==> App (Expo)"
cd mobile
npm install
npx expo install --fix   # alinha as versões com o SDK do Expo instalado
[ -f .env ] || cp .env.example .env
cd ..

echo ""
echo "Pronto! Agora:"
echo "  1) cd backend && npm run dev"
echo "  2) edite mobile/.env com o IP do seu computador"
echo "  3) cd mobile && npx expo start"
echo "Login de demonstração: (11) 99999-0000 · senha demo12345"
