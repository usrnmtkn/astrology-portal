import {readFileSync} from 'node:fs';
import path from 'node:path';
import ts from 'typescript';


// Prove a complete, independent width × theme matrix from the declaration.
// Never merge arbitrary titles, projects, data dimensions or fixture branches.
function matrix(call) {
  const title=call.arguments[0];
  if(!ts.isTemplateExpression(title)||title.templateSpans.length!==2)return;
  const axes=new Map();
  let top=call.parent;
  if(!ts.isExpressionStatement(top))return;
  for(let i=0;i<2;i++) {
    let parent=top.parent;
    if(ts.isBlock(parent)&&parent.statements.length===1)parent=parent.parent;
    if(!ts.isForOfStatement(parent)||!ts.isVariableDeclarationList(parent.initializer)||
      !ts.isArrayLiteralExpression(parent.expression))return;
    const name=parent.initializer.declarations[0].name.getText();
    if(name==='width'&&parent.expression.elements.every(ts.isNumericLiteral)) {
      axes.set(name,parent.expression.elements.map(n=>Number(n.text)));
    } else if(name==='theme'&&parent.expression.elements.every(ts.isStringLiteral)) {
      axes.set(name,parent.expression.elements.map(n=>n.text));
    } else return;
    top=parent;
  }
  const widths=axes.get('width'),themes=axes.get('theme');
  if(!widths||themes?.length!==2||!themes.includes('dark')||!themes.includes('light')||
    !widths.some(w=>w<=800)||!widths.some(w=>w>800))return;
  if(new Set(title.templateSpans.map(s=>s.expression.getText())).size!==2||
    !title.templateSpans.every(s=>axes.has(s.expression.getText())))return;
  const render=(width,theme)=>title.head.text+title.templateSpans.map(s=>
    (s.expression.getText()==='width'?width:theme)+s.literal.text).join('');
  const mobile=widths.includes(390)?390:Math.min(...widths);
  const desktop=widths.includes(1440)?1440:Math.max(...widths);
  return {top,pair:button=>[render(mobile,button?'dark':'light'),render(desktop,button?'light':'dark')]};
}

function buttonName(node) {
  if(!ts.isCallExpression(node)||!ts.isPropertyAccessExpression(node.expression)||
    node.expression.name.text!=='getByRole'||node.arguments[0]?.text!=='button')return;
  const options=node.arguments[1];
  if(!options||!ts.isObjectLiteralExpression(options))return;
  const p=options.properties.find(p=>ts.isPropertyAssignment(p)&&p.name.getText()==='name');
  if(p&&ts.isStringLiteralLike(p.initializer))return p.initializer;
}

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
        if(node.arguments.length<2||!body||!(ts.isArrowFunction(body)||ts.isFunctionExpression(body))) {unsafe=true;return;}
        const line=ast.getLineAndCharacterOfPosition(node.getStart(ast)).line+1;
        const options=node.arguments[1];
        const focus=ts.isObjectLiteralExpression(options)&&options.properties.some(p=>
          ts.isPropertyAssignment(p)&&p.name.getText()==='tag'&&p.initializer.text==='@ui-focus');
        cases.push({call:node,body,line,text:node.getText(ast),focus,matrix:matrix(node)});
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
  return {source,cases,outside,helpers,hooks};
}

// Follow local helper calls and selector constants, including code shared by
// every case through beforeEach/afterEach. Ignore test titles and comments.
function signals(index,body,values) {
  const selectors=new Set(),ancestors=new Set(),buttons=new Set(),methods=new Set(),seen=new Set();
  function visit(node) {
    if(seen.has(node))return;
    seen.add(node);
    if(ts.isIdentifier(node)) {
      if(values?.has(node.text))visit(values.get(node.text));
      for(const helper of index.helpers.get(node.text)??[]) {
        if(helper.scope.pos<=node.pos&&node.end<=helper.scope.end)visit(helper.node);
      }
    }
    if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)) {
      const method=node.expression.name.text;
      methods.add(method);
      const name=buttonName(node);
      if(name)buttons.add(name.text);
      if(values&&['locator','getByRole','getByTestId','getByText'].includes(method)) {
        // Only the terminal locator is the assertion subject.
        for(const arg of node.arguments)visit(arg);
        return;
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
  if(!values)for(const hook of index.hooks)if(hook.scope.pos<=body.pos&&body.end<=hook.scope.end)visit(hook.node);
  return {selectors,ancestors,buttons,methods};
}


// Only follow values feeding an assertion. A click, page visit or screenshot
// elsewhere in the same journey is not evidence about the assertion's subject.
function assertions(index,item) {
  const results=[],values=new Map(),visited=new Set();
  function collect(node) {
    if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.initializer)values.set(node.name.text,node.initializer);
    if(ts.isCallExpression(node)) {
      if(['expect','expect.poll','expect.soft'].includes(node.expression.getText())&&node.arguments.length) {
        const method=node.parent.parent;
        const matcher=ts.isCallExpression(method)&&ts.isPropertyAccessExpression(method.expression)?method.expression.name.text:undefined;
        if(!['toHaveText','toContainText','toHaveValue','toHaveValues'].includes(matcher))
          results.push({subject:node.arguments[0],matcher,property:matcher==='toHaveCSS'?method.arguments[0]?.text:undefined});
      }
      const key=node.expression.getText();
      for(const helper of index.helpers.get(key)??[])if(!visited.has(helper)&&
        helper.scope.pos<=node.pos&&node.end<=helper.scope.end) {
        visited.add(helper);
        collect(helper.node);
      }
    }
    ts.forEachChild(node,collect);
  }
  collect(item.body);
  return results.map(result=>({...result,...signals(index,result.subject,values)}));
}

// A caption-only edit in a journey that uses the same button for navigation
// can be covered by its direct test. Never discard other edits to the journey.
function locatorRename(before,after,labels) {
  if(labels?.length!==2||labels[0]===labels[1])return false;
  let source=after.text;
  const start=after.call.getStart();
  const replacements=[];
  function visit(node) {
    const name=buttonName(node);
    if(name?.text===labels[1]&&ts.isPropertyAccessExpression(node.parent)&&node.parent.name.text==='click')
      replacements.push([name.getStart()-start+1,name.end-start-1]);
    ts.forEachChild(node,visit);
  }
  visit(after.body);
  for(const [a,b] of replacements.reverse())source=source.slice(0,a)+labels[0]+source.slice(b);
  return source===before.text;
}

// Splitting a focused assertion block out of a long journey shouldn't run
// the journey too. Require identical setup outside that block, the same
// navigation actions, and an exact copy of every moved statement.
function extracted(before,after,added) {
  if(!added.length||!ts.isBlock(before.body.body)||!ts.isBlock(after.body.body))return false;
  const shell=item=>item.text.slice(0,item.body.body.getStart()-item.call.getStart());
  if(shell(before)!==shell(after))return false;
  const statements=item=>item.body.body.statements.map(s=>s.getText());
  const prior=statements(before),current=statements(after);
  let start=0;
  while(start<prior.length&&prior[start]===current[start])start++;
  while(prior.length>start&&current.length>start&&prior.at(-1)===current.at(-1)) {
    prior.pop();current.pop();
  }
  const moved=prior.slice(start),remaining=current.slice(start);
  if(!moved.length)return false;
  if(remaining.length) {
    const declaration=before.body.body.statements[start];
    if(!ts.isVariableStatement(declaration)||declaration.declarationList.declarations.length!==1)return false;
    const {name,initializer}=declaration.declarationList.declarations[0];
    if(!initializer||!buttonName(initializer))return false;
    const action='await '+name.getText()+'.click();';
    const i=moved.indexOf(action);
    if(i===-1||remaining[0]!=='await '+initializer.getText()+'.click();'||
      !remaining.slice(1).every((s,j)=>s===moved[i+j+1]))return false;
  }
  return added.some(item=>{
    if(!ts.isBlock(item.body.body))return false;
    const target=statements(item);
    return target.some((_,i)=>moved.every((s,j)=>s===target[i+j]));
  });
}

export function createCasePlanner(root,previous) {
  const cache=new Map(),partial=new Map(),controls=new Map(),edits=[];
  const index=file=>{
    if(!cache.has(file))cache.set(file,indexCases(file,readFileSync(path.join(root,file),'utf8')));
    return cache.get(file);
  };
  const whole=new Set();
  function add(file,item,pair) {
    if(!partial.has(file))partial.set(file,new Map());
    const lines=partial.get(file);
    if(!lines.has(item.line)||!pair)lines.set(item.line,pair);
  }
  function edited(file) {
    const current=index(file),source=previous(file),prior=indexCases(file,source);
    if(!current||!prior||current.source===source)return whole.add(file);
    // An appended, self-contained test matrix has no effect on older tests.
    const extra=current.cases.slice(prior.cases.length);
    if(extra.length) {
      if(!extra.every(item=>item.focus&&item.matrix&&ts.isSourceFile(item.matrix.top.parent)))return whole.add(file);
      const text=current.source;
      let prefix=text;
      for(const item of [...extra].reverse()) {
        const {top}=item.matrix;
        prefix=prefix.slice(0,top.getStart())+prefix.slice(top.end);
      }
      const original=indexCases(file,prefix.trimEnd());
      if(!original||JSON.stringify(original.outside)!==JSON.stringify(indexCases(file,source.trimEnd()).outside))return whole.add(file);
    } else if(JSON.stringify(current.outside)!==JSON.stringify(prior.outside))return whole.add(file);
    for(const [i,item] of current.cases.entries()) {
      const before=prior.cases[i];
      if(before&& (item.text===before.text||extracted(before,item,extra)))continue;
      edits.push({file,item,before});
    }
  }
  function ui(file,control) {
    if(!controls.has(control))controls.set(control,new Set());
    controls.get(control).add(file);
  }
  function finish() {
    const covered=new Map();
    for(const [control,files] of controls) {
      const direct=[],fallback=new Map();
      const matches=evidence=>[...control.classes].some(name=>evidence.selectors.has(name)||
        control.changedClasses.has(name)&&evidence.ancestors.has(name))||
        control.indirect.some(match=>match(evidence));
      for(const file of files) {
        const current=index(file);
        if(!current){whole.add(file);continue;}
        const possible=[];
        for(const item of current.cases) {
          const evidence=item.evidence??=signals(current,item.body);
          if(matches(evidence)||control.related?.some(match=>match(evidence)))possible.push(item);
          const checks=item.checks??=assertions(current,item);
          const check=checks.find(a=>matches(a)&&(!control.properties||!a.property||
            control.properties.has(a.property)||control.properties.has(a.property.split('-')[0])));
          if(check)direct.push({file,item,button:check.buttons.size>0});
        }
        fallback.set(file,possible);
      }
      if(!direct.length) {
        // No proven assertion for this control. Preserve its existing coverage.
        for(const [file,possible] of fallback) {
          if(!possible.length)whole.add(file);
          for(const item of possible)add(file,item);
        }
        continue;
      }
      const focused=direct.filter(d=>d.item.focus);
      for(const {file,item,button} of focused.length?focused:direct) {
        add(file,item,control.keepMatrix?undefined:item.matrix?.pair(button));
      }
      for(const file of files) {
        if(!covered.has(file))covered.set(file,[]);
        covered.get(file).push(control);
      }
    }
    for(const {file,item,before} of edits) {
      if(before&&covered.get(file)?.some(control=>locatorRename(before,item,control.labels)))continue;
      if(!before&&item.focus&&item.matrix) {
        const checks=item.checks??=assertions(index(file),item);
        add(file,item,item.matrix.pair(checks.some(check=>check.buttons.size>0)));
      } else if(!partial.get(file)?.has(item.line))add(file,item);
    }
    const scopes={},variants={};
    for(const [file,lines] of partial) {
      if(whole.has(file))continue;
      const pairs=[...lines].filter(([,pair])=>pair);
      if(pairs.length)variants[file]=Object.fromEntries(pairs);
      if(pairs.length||lines.size<index(file).cases.length)scopes[file]=[...lines.keys()].sort((a,b)=>a-b);
      whole.add(file);
    }
    return {...(Object.keys(scopes).length?{browserCases:scopes}:{}),
      ...(Object.keys(variants).length?{browserVariants:variants}:{})};
  }
  return {whole,edited,ui,finish};
}
