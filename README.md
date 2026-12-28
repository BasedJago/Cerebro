# Cérebro

Abra [Cerebro.exe](dist/Cerebro.exe) no Windows. Selecione a pasta que contém suas notas Markdown na primeira abertura. A engrenagem permite trocar de pasta, escolher os modos da memória e configurar a aparência, a leitura e os atalhos.

[Tela inicial](docs/imagens/inicio.png) · [Grafo interativo](docs/imagens/memoria.png) · [Editor dividido](docs/imagens/editor.png)

## Fluxo de trabalho

- **Início** reúne notas recentes, tags e um mapa das ligações. **Nota de hoje** abre ou cria o Markdown da data local em `Diário/` ou em `02 Journal/Daily/` no modelo complexo.
- **Ctrl+O** abre uma nota por nome, caminho ou alias. **Ctrl+P** procura ações. **Ctrl+N** cria uma nota na pasta selecionada. Clique com o botão direito em uma pasta ou arquivo para ver as ações.
- O botão **Ordenar** ao lado de **Arquivos** organiza a árvore por nome, alteração, criação ou ordem manual. A data de criação vem do sistema de arquivos e pode mudar ao copiar uma nota.
- **Ctrl+K** pesquisa por trecho, sem diferenciar maiúsculas ou acentos. Combine palavras, frases e filtros. Experimente `"plano de ação" pasta:"10 Projects" tag:prioridade`, `nome:revisão` ou `prop:status=ativo`. A pesquisa oferece filtros por correspondência textual e ordenação por relevância, nome ou alteração.
- **Editar**, **Dividir** e **Ler** alternam entre Markdown, prévia ao lado e texto renderizado. Use **Ctrl+L** ou digite `[[` para inserir um link. O painel direito mostra sumário, propriedades YAML e links nos dois sentidos. O ícone de olho abre uma amostra da nota de destino.
- **Ctrl+S** grava a nota ativa. O ponto na aba indica edição pendente. O conteúdo não salvo permanece em memória durante a sessão. Se outra ferramenta alterar a nota, compare versões e escolha qual manter ou salve uma cópia.
- **Tarefas** reúne itens Markdown como `- [ ] Revisar` e `- [x] Concluído`. Clique em uma tarefa para editar a linha de origem.
- **Ctrl+G** abre a exploração. Escolha o modo no seletor. Na engrenagem, habilite e ordene os 12 modos. Use a roda para ampliar, arraste a tela com o botão direito, arraste nós com o esquerdo e clique para abrir a nota. O grafo local considera os links de entrada e saída da nota ativa. O botão de enquadramento preserva posições manuais e o de restaurar as remove.
- **Diagnóstico** aponta vínculos sem destino, notas isoladas, nomes repetidos, YAML inválido e arquivos ignorados. A exportação do diagnóstico contém apenas contagens. **Alt+R** atualiza os arquivos. Também há uma atualização ao recuperar o foco da janela se não houver edições pendentes.

## Arquivos, importação e recuperação

O vault contém as pastas e notas `.md` da pessoa. O aplicativo lê Markdown UTF-8. Na tela **Geral**, importe notas de uma pasta independente ou exporte uma cópia com data e hora. A importação ignora destinos existentes e oferece backup. Os protótipos mostram a lista de arquivos antes de criar. O modelo complexo inclui orientações em `AGENTS.md` para o registro diário de conversas por agentes compatíveis. O Cérebro não captura conversas de outros programas.

- `config.ini` fica junto de `main.py` ou do executável. Guarda a pasta ativa, preferências, atalhos e o estado de cada cérebro, incluindo posições, filtros, abas, pesquisas, favoritos e recentes. Cada instalação lê o arquivo de sua própria pasta.
- `data.json` fica na pasta **pai** do vault. Guarda o índice de ligações com caminhos relativos, sem o texto das notas. A pesquisa usa SQLite FTS5 em memória ou busca direta nos textos carregados quando a extensão está indisponível. A abertura relê as notas. Atualizações posteriores comparam tamanho e data. Use **Reconstruir índice** em Diagnóstico para forçar uma nova leitura.
- Movimentações e exclusões exibem os vínculos afetados. **Revise os links manualmente** depois de alterar caminhos. **Alt+Z** desfaz a última movimentação ou exclusão na sessão atual. A recuperação local e as cópias anteriores à importação ficam em `%LOCALAPPDATA%\Cerebro\Recuperacao`. A exclusão de uma pasta com itens incompatíveis é bloqueada.
- A prévia omite imagens externas e desativa HTML bruto. O mapa usa apenas relações resolvidas entre notas diferentes. Uma referência Markdown relativa deve apontar para o caminho correto. Um wikilink curto pode usar um nome ou alias único. Prefira o caminho completo para distinguir notas homônimas.

## Desenvolvimento

Use Python 3.12 no Windows e o runtime WebView2. O aplicativo executa em uma porta temporária de loopback. Se o módulo pywebview não estiver instalado, a interface abre no navegador.

```powershell
python -m pip install -r requirements.txt
python main.py
```

Execute [Executar.cmd](Executar.cmd) para gerar `dist\Cerebro.exe`. Compile [instalador.iss](instalador.iss) com o Inno Setup para gerar o instalador. Os ícones Lucide estão incluídos com a [licença](frontend/LUCIDE-LICENSE).

## Referências de produto

A navegação incorpora ideias dos [backlinks](https://obsidian.md/help/plugins/backlinks) e do [seletor rápido](https://obsidian.md/help/plugins/quick-switcher) do Obsidian. A pesquisa combina texto e filtros, como na [busca do Joplin](https://joplinapp.org/help/apps/search/). A sintaxe disponível no Cérebro está descrita acima.
