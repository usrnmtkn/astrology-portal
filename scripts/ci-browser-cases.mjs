import {readFileSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// Source locations come from this checkout, never a saved title or a previous
// revision. A loop can register many Playwright identities at one location.
function indexCases(file,source) {
  if(!source)return;
  const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
  if(ast.parseDiagnostics.length)return;
  const cases=[],outside=[],helpers=new Map(),hooks=[];
  const fixtures=new Set(['test']);
  for(const statement of ast.statements)if(ts.isImportDeclaration(statement)) {
    const names=statement.importClause?.namedBindings;
    if(names&&ts.isNamedImports(names))for(const item of names.elements) {
      if(/^(?:test|\w+Test)$/u.test((item.propertyName??item.name).text))fixtures.add(item.name.text);
    }
  }
  let cursor=0,unsafe=false;
  function visit(node) {
    if(ts.isCallExpression(node)) {
      const call=node.expression.getText(ast);
      if(fixtures.has(call)) {
        const body=node.arguments.at(-1);
        if(!body||!(ts.isArrowFunction(body)||ts.isFunctionExpression(body))) {unsafe=true;return;}
        const line=ast.getLineAndCharacterOfPosition(node.getStart(ast)).line+1;
        cases.push({body,line,text:node.getText(ast)});
        outside.push(source.slice(cursor,node.getStart(ast)));
        cursor=node.end;
        return;
      }
      const fixture=call.match(/^[\w$]+/u)?.[0];
      if(fixtures.has(fixture)) {
        const method=call.slice(fixture.length);
        if(['.beforeEach','.afterEach'].includes(method))hooks.push({node,scope:ts.findAncestor(node,ts.isFunctionLike)??ast});
        else if(!['.describe','.describe.parallel','.use','.setTimeout'].includes(method))unsafe=true;
      }
    }
    if((ts.isFunctionDeclaration(node)||ts.isVariableDeclaration(node))&&node.name&&ts.isIdentifier(node.name)) {
      const name=node.name.text;
      if(!helpers.has(name))helpers.set(name,[]);
      helpers.get(name).push({node,scope:ts.findAncestor(node.parent,ts.isFunctionLike)??ast});
    }
    ts.forEachChild(node,visit);
  }
  visit(ast);
  if(unsafe||!cases.length||new Set(cases.map(c=>c.line)).size!==cases.length)return;
  outside.push(source.slice(cursor));
  return {cases,outside,helpers,hooks};
}

// Follow local helper calls and selector constants, including code shared by
// every case through beforeEach/afterEach. Ignore test titles and comments.
function signals(index,body) {
  const selectors=new Set(),ancestors=new Set(),buttons=new Set(),methods=new Set(),seen=new Set();
  function visit(node) {
    if(seen.has(node))return;
    seen.add(node);
    if(ts.isIdentifier(node)) {
      for(const helper of index.helpers.get(node.text)??[]) {
        if(helper.scope.pos<=node.pos&&node.end<=helper.scope.end)visit(helper.node);
      }
    }
    if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)) {
      const method=node.expression.name.text;
      methods.add(method);
      if(method==='getByRole'&&node.arguments[0]?.text==='button') {
        const options=node.arguments[1];
        if(options&&ts.isObjectLiteralExpression(options))for(const p of options.properties) {
          if(ts.isPropertyAssignment(p)&&p.name.getText()==='name'&&ts.isStringLiteralLike(p.initializer))buttons.add(p.initializer.text);
        }
      }
    }
    if(ts.isStringLiteralLike(node)||ts.isTemplateLiteralToken(node)||ts.isRegularExpressionLiteral(node)) {
      for(const match of node.text.matchAll(/(?:^|[.\s/])([a-zA-Z_][\w-]*-[\w-]+)/gu)) {
        // A retained ancestor used to locate a descendant is not a check of
        // the container itself. Removing the class still breaks that locator.
        const tail=node.text.slice(match.index+match[0].length);
        (/^\s*[>+~]|^\s+[^, ]/u.test(tail)?ancestors:selectors).add(match[1]);
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(body);
  for(const hook of index.hooks)if(hook.scope.pos<=body.pos&&body.end<=hook.scope.end)visit(hook.node);
  return {selectors,ancestors,buttons,methods};
}

export function createCasePlanner(root,previous) {
  const cache=new Map(),partial=new Map();
  const index=file=>{
    if(!cache.has(file))cache.set(file,indexCases(file,readFileSync(path.join(root,file),'utf8')));
    return cache.get(file);
  };
  // A whole-file dependency always wins, regardless of changed-file order.
  const whole=new Set();
  function add(file,matches) {
    const current=index(file);
    if(!current||!matches?.length){whole.add(file);return;}
    if(!partial.has(file))partial.set(file,new Set());
    for(const item of matches)partial.get(file).add(item.line);
  }
  function edited(file) {
    const current=index(file),prior=indexCases(file,previous(file));
    // Imports, shared setup, loop inputs, serial suites and fixture changes
    // cannot be attributed to a single independently registered test.
    if(!current||!prior||JSON.stringify(current.outside)!==JSON.stringify(prior.outside))return whole.add(file);
    add(file,current.cases.filter((c,i)=>c.text!==prior.cases[i].text));
  }
  function ui(file,layout) {
    if(whole.has(file))return;
    const current=index(file);
    const matches=current?.cases.filter(item=>{
      const evidence=item.evidence??=signals(current,item.body);
      return [...layout.classes].some(name=>evidence.selectors.has(name)||
        layout.changedClasses.has(name)&&evidence.ancestors.has(name))||
        layout.indirect.some(matches=>matches(evidence));
    });
    add(file,matches);
  }
  function finish() {
    const scopes={};
    for(const [file,lines] of partial) {
      if(!whole.has(file)&&lines.size<index(file).cases.length)scopes[file]=[...lines].sort((a,b)=>a-b);
      whole.add(file);
    }
    return Object.keys(scopes).length?{browserCases:scopes}:{};
  }
  return {whole,edited,ui,finish};
}
