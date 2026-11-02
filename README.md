# Pousada Praia Mar · Sistema Administrativo

Painel de controle para administrar os 6 quartos da Pousada Praia Mar (Baixú, Auê, Maian, Hayô, Hahâu e Angorô).

## Como usar

Abra o arquivo `index.html` no navegador (Chrome ou Edge). Não é preciso instalar nada.

- Usuário inicial: `admin`
- Senha inicial: `admin123` (altere em **Configurações** após o primeiro acesso)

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

O login protege só contra acesso casual. Ele não é uma camada de segurança real, porque não existe servidor.
