# Pousada Praia Mar · Sistema Administrativo

Painel de controle para administrar os 6 quartos da Pousada Praia Mar (Baixú, Auê, Maian, Hayô, Hahâu e Angorô).

## Como usar

Abra o arquivo `index.html` no navegador (Chrome ou Edge). Não é preciso instalar nada.

No **primeiro acesso**, o sistema pede para criar o usuário e a senha do administrador (não existe senha padrão) e mostra um **código de recuperação**. Guarde esse código em local seguro: ele é a única forma de recuperar o acesso se a senha ou o usuário forem esquecidos.

## Funcionalidades

- **Dashboard**: quartos ocupados, disponíveis e em limpeza, taxa de ocupação do mês, reservas de hoje e mapa dos quartos
- **Reservas**: calendário de 14 dias, bloqueio de reservas conflitantes e controle de capacidade
- **Mapa de Quartos**: status de cada quarto (Disponível, Ocupado, Limpeza, Manutenção)
- **Hóspedes**: cadastro e histórico de estadias
- **Check-in / Check-out**: cobrança com extras e desconto, com lançamento automático no financeiro
- **Financeiro**: receitas, despesas e saldo do mês
- **Relatórios**: ocupação, diária média (ADR), RevPAR, gráficos de 6 meses e exportação em CSV
- **Configurações**: dados da pousada, quartos, senha e backup em planilha do Excel (.xlsx)

## Estrutura

```
index.html      tela de login
painel.html     painel administrativo
css/style.css   estilos
js/data.js      armazenamento (localStorage) e dados iniciais
js/xlsx.js      geração e leitura das planilhas de backup (.xlsx)
js/app.js       telas e regras do sistema
img/logo.jpg    logo da pousada
```

## Importante

Os dados ficam salvos **no navegador** de quem usa (localStorage). Eles não são compartilhados entre computadores e somem se o histórico do navegador for limpo. Use **Configurações → Baixar backup** com frequência. O backup é uma planilha do Excel que pode ser aberta e consultada normalmente. Para recuperar os dados, use **Restaurar backup** com o mesmo arquivo.

### Segurança do acesso

- A senha e o código de recuperação são guardados só como hash criptográfico (PBKDF2-SHA256, 600.000 iterações, com salt). Nunca ficam gravados em texto.
- Após 5 tentativas erradas, o acesso fica bloqueado temporariamente (5, 10, 20… até 60 minutos).
- A sessão termina ao fechar o navegador ou após 30 minutos sem uso.
- Usuário e senha não entram no backup.

Limitação: como o sistema funciona sem servidor, os dados ficam no navegador do computador. Quem tiver acesso ao computador e conhecimento técnico (ferramentas de desenvolvedor do navegador) consegue ler os dados armazenados. Para proteção total e acesso de vários aparelhos, é necessária uma versão com servidor e banco de dados.
