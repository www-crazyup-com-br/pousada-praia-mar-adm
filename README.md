# Pousada Praia Mar · Sistema Administrativo

Painel de controle para administrar os 6 quartos da Pousada Praia Mar (Baixú, Auê, Maion, Hayô, Hahâu e Angorró).
Funciona no computador e no celular com o mesmo login. Os dados ficam na nuvem (Firebase) e são sincronizados em tempo real.

## Como usar

Acesse pelo endereço do painel (no computador ou no celular):
**https://adm.pousadapraiamarcaraiva.com.br/** (hospedado na Vercel)

- **Primeiro acesso:** o sistema pede para criar o usuário, o e-mail de recuperação e a senha do administrador. Não existe senha padrão.
- **Login:** usuário (ou e-mail) e senha, em qualquer aparelho.
- **Esqueci minha senha:** o sistema envia um link para o e-mail de recuperação.
- **Esqueci o usuário:** entre digitando o e-mail no lugar do usuário.

## Funcionalidades

- **Dashboard**: quartos ocupados, disponíveis e em limpeza, taxa de ocupação do mês, reservas de hoje e mapa dos quartos
- **Reservas**: calendário de 14 dias, bloqueio de reservas conflitantes e controle de capacidade
- **Mapa de Quartos**: status de cada quarto (Disponível, Ocupado, Limpeza, Manutenção)
- **Hóspedes**: cadastro e histórico de estadias
- **Check-in / Check-out**: cobrança com extras e desconto, com lançamento automático no financeiro
- **Financeiro**: receitas, despesas e saldo do mês
- **Relatórios**: ocupação, diária média (ADR), RevPAR, gráficos de 6 meses e exportação em CSV
- **Configurações**: dados da pousada, avisos de reserva, quartos, acesso (usuário, e-mail e senha) e backup em planilha do Excel (.xlsx)
- **Avisos de reserva**: notificação no celular ou no computador a cada reserva paga pelo site, mesmo com o painel fechado

## Estrutura

```
index.html             tela de acesso (primeiro acesso, login e recuperação de senha)
painel.html            painel administrativo
css/style.css          estilos
js/firebase-config.js  dados de conexão do projeto Firebase
js/nuvem.js            login (Firebase Authentication) e sincronização (Cloud Firestore)
js/data.js             utilitários e dados iniciais
js/xlsx.js             geração e leitura das planilhas de backup (.xlsx)
js/app.js              telas e regras do sistema
firestore.rules        regras de segurança do banco de dados
sw.js                  mostra os avisos de reserva (service worker), mesmo com o painel fechado
manifest.webmanifest   ícone e nome do painel instalado na tela de início
img/logo.jpg           logo da pousada
img/icone-*.png        ícones do painel instalado (180, 192 e 512 px)
```

## Configuração do Firebase (feita uma única vez)

1. Em https://console.firebase.google.com, crie um projeto (o Google Analytics pode ficar desativado).
2. **Authentication → Começar → E-mail/senha → Ativar**.
3. **Authentication → Configurações → Domínios autorizados**: adicione `adm.pousadapraiamarcaraiva.com.br`.
4. **Firestore Database → Criar banco de dados**: local `southamerica-east1 (São Paulo)`, modo **produção**.
5. **Firestore Database → Regras**: cole o conteúdo de `firestore.rules` e clique em **Publicar**.
6. **Configurações do projeto → Seus apps → Web (`</>`)**: registre o app e copie o objeto `firebaseConfig` para `js/firebase-config.js`.

Os valores de `firebaseConfig` são identificadores públicos do projeto, não senhas. A proteção dos dados é feita pelas regras de segurança.

## Segurança

- Login pelo Firebase Authentication (Google): as senhas ficam guardadas só no servidor, com hash, e nunca no navegador.
- O servidor bloqueia tentativas repetidas de senha errada.
- Regras do banco: só a conta do administrador lê e grava os dados. Qualquer outra conta, mesmo logada, é barrada.
- A sessão termina ao fechar o navegador ou após 30 minutos sem uso.
- Os dados não ficam gravados no aparelho depois de sair.
- O backup em planilha não inclui usuário nem senha.

## Pagamento online (Mercado Pago)

O site cobra as reservas pelo **Mercado Pago (Checkout Pro)**: o hóspede escolhe sinal de 50% ou valor integral
e paga com Pix, cartão de crédito (até 12x), cartão de débito ou saldo do Mercado Pago. Boleto fica desligado.
Quem conversa com o Mercado Pago é um pequeno servidor no **Cloudflare Workers** (plano gratuito, sem cartão),
na pasta `pagamentos/`. O Firebase continua no plano gratuito (Spark), só guardando os dados.

| Endereço | O que faz |
|---|---|
| `POST /criar` | Recebe a reserva do site, recalcula o valor com o `js/config.js` publicado, grava o pedido em `pedidos_site` e devolve o link do checkout |
| `POST /webhook` | Recebe o aviso de pagamento, consulta o pagamento na API do Mercado Pago, marca o pedido como **pago** e bloqueia as datas no calendário do site |
| todo dia às 4h | Marca como **expirado** o pedido que ficou mais de 24 horas sem pagamento |

O servidor entra no Firebase com um usuário **robô** (Authentication, e-mail `robo-pagamentos@pousada-praia-mar.firebaseapp.com`).
As regras do banco (`firestore.rules`, função `ehRobo`) só deixam esse usuário mexer em `pedidos_site` e `publico/ocupacao`.
Não apague esse usuário em Authentication.

**Reserva automática.** Quando o pagamento é aprovado, o painel (qualquer aparelho aberto) cria sozinho a reserva no quarto pago,
usa o cadastro do hóspede se já existir (mesmo e-mail, CPF ou telefone) ou cria um novo, e lança o valor recebido no financeiro.
Tudo isso é gravado num único passo na nuvem (transação): dois aparelhos abertos nunca criam a mesma reserva duas vezes.

Proteções contra erro:
- **Mesmo quarto e datas ao mesmo tempo:** enquanto um hóspede está no checkout (60 min) ou com o cartão em análise,
  as datas ficam seguras no servidor e outro hóspede recebe "Outra pessoa está pagando este quarto nessas datas agora".
- **Pagar duas vezes a mesma reserva:** ao abrir um novo checkout, o anterior é encerrado; se mesmo assim chegar um
  segundo pagamento aprovado, ele é **devolvido automaticamente** e fica registrado no pedido.
- **Aviso repetido do Mercado Pago:** é ignorado (nada muda nem duplica).
- **Pedido excluído antes de o Pix cair:** o pedido é refeito a partir dos dados guardados no pagamento.
- **Preço mudou enquanto o hóspede reservava:** o site mostra o valor novo e só segue depois de o hóspede confirmar.
- **Datas já reservadas no painel, quarto lotado, valor pago menor, devolução ou contestação (chargeback):** o pedido
  **não** vira reserva sozinho e aparece em **Reservas do site → Precisa de atenção**, com o motivo. Aprove manualmente
  (escolhendo outro quarto, se for o caso) ou marque o alerta como resolvido.

**Cancelar reserva (um clique).** Em **Reservas**, o botão 🚫 abre "Cancelar reserva": mostra o valor pago e a regra da
política (devolução integral até 7 dias, ou 3 em datas especiais; depois, a pousada retém `cancelamentoRetencao` = 50%,
no `js/config.js` do site) e sugere quanto devolver. O valor pode ser mudado na hora. Ao confirmar:
- se foi paga pelo Mercado Pago, o valor é **devolvido na hora** pelo servidor (`POST /estornar`, que só aceita o login do
  administrador; uma chave por cancelamento evita devolver duas vezes);
- a reserva é **arquivada** (some de todas as listas e fica em **Reservas → Canceladas (arquivo)**, com devolvido e retido);
- o financeiro perde os lançamentos da reserva e fica só com a **retenção**, se houver;
- o pedido do site vai para **Cancelados (arquivo)** e as datas ficam livres no site.

### Avisos de reserva no celular
Quando uma reserva do site é paga (ou um pagamento precisa de atenção: valor menor, duplicado, contestação),
o servidor manda uma notificação para todos os aparelhos que ativaram os avisos.

- **Ativar:** no painel, **Configurações → Avisos de reserva → Ativar avisos neste aparelho**. Vale por aparelho e por
  navegador: cada administrador ativa no celular e no computador que usa. Chega um aviso de teste na hora.
- **iPhone/iPad (iOS 16.4 ou mais novo):** só funciona com o painel na tela de início. No Safari: **Compartilhar →
  Adicionar à Tela de Início**, abrir pelo ícone novo, entrar e ativar.
- **Não chegou?** Confira se as notificações do navegador estão liberadas para o painel e se o celular não está em
  "Não perturbe" ou economia de bateria forte.
- Os aparelhos ficam em `avisos_push` no Firestore. O servidor apaga sozinho o aparelho que desativou os avisos.
- Chaves: `VAPID_PUBLICA` (em `pagamentos/wrangler.toml` e em `js/app.js`, a mesma nas duas) e a senha
  `VAPID_PRIVADA` (`npx wrangler secret put VAPID_PRIVADA`). Trocar o par obriga todos a ativar de novo.

### Configuração (uma vez), na pasta `pagamentos`
1. Conta gratuita no Cloudflare e login neste computador: `npx wrangler login`.
2. Mercado Pago: em https://www.mercadopago.com.br/developers, **Suas integrações → Criar aplicação** (Checkout Pro).
3. Senhas (cada comando pede o valor; cole e tecle Enter):
   - `npx wrangler secret put MP_ACCESS_TOKEN` → Access Token do Mercado Pago
   - `npx wrangler secret put MP_WEBHOOK_SECRET` → assinatura secreta dos Webhooks
   - `ROBO_SENHA` → senha do usuário robô (gravada junto com a criação do usuário)
   - `npx wrangler secret put VAPID_PRIVADA` → chave privada dos avisos de reserva (par da `VAPID_PUBLICA`)
4. Publicar: `npm install` e `npx wrangler deploy`. O endereço fica `https://pousada-praia-mar-pagamentos.<sua-conta>.workers.dev`.
5. Mercado Pago → sua aplicação → **Webhooks**: URL `https://pousada-praia-mar-pagamentos.<sua-conta>.workers.dev/webhook`, evento **Pagamentos**.
6. Site: em `js/config.js`, `mercadoPago.funcaoUrl` = `https://pousada-praia-mar-pagamentos.<sua-conta>.workers.dev/criar`.
7. Parcelamento sem juros (até 6x): configurado na conta do Mercado Pago.

Para trocar as credenciais de teste pelas de produção, rode de novo `npx wrangler secret put MP_ACCESS_TOKEN` com o novo Access Token.
Testes das regras: `node teste.mjs` (na pasta `pagamentos`). Registros do servidor: `npx wrangler tail`.
