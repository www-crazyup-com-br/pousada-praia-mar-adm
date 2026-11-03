# Pousada Praia Mar · Sistema Administrativo

Painel de controle para administrar os 6 quartos da Pousada Praia Mar (Baixú, Auê, Maion, Hayô, Hahâu e Angorró).
Funciona no computador e no celular com o mesmo login. Os dados ficam na nuvem (Firebase) e são sincronizados em tempo real.

## Como usar

Acesse pelo link do GitHub Pages (no computador ou no celular):
**https://gleidson-desenvolvimento.github.io/painel-ADM-pousada-praia-mar/**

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
- **Configurações**: dados da pousada, quartos, acesso (usuário, e-mail e senha) e backup em planilha do Excel (.xlsx)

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
img/logo.jpg           logo da pousada
```

## Configuração do Firebase (feita uma única vez)

1. Em https://console.firebase.google.com, crie um projeto (o Google Analytics pode ficar desativado).
2. **Authentication → Começar → E-mail/senha → Ativar**.
3. **Authentication → Configurações → Domínios autorizados**: adicione `gleidson-desenvolvimento.github.io`.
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
