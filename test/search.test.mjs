import test from 'node:test';
import assert from 'node:assert/strict';

const {
  matchesSearchResult,
  renderSearchResponse,
  renderSearchResultLine,
} = await import('../dist/tools/search.js');

test('matchesSearchResult matches a type by its fully qualified class name', () => {
  assert.equal(
    matchesSearchResult(
      {
        category: 'type',
        label: 'PreAuthorize',
        qualifiedName: 'org.springframework.security.access.prepost.PreAuthorize',
        url: 'org/springframework/security/access/prepost/PreAuthorize.html',
      },
      'org.springframework.security.access.prepost.PreAuthorize'
    ),
    true
  );
});

test('matchesSearchResult matches a member by its fully qualified member reference', () => {
  assert.equal(
    matchesSearchResult(
      {
        category: 'member',
        label: 'join(Object[], String)',
        qualifiedName: 'org.apache.commons.lang3.StringUtils',
        url: 'org/apache/commons/lang3/StringUtils.html#join(java.lang.Object[],java.lang.String)',
      },
      'org.apache.commons.lang3.StringUtils.join'
    ),
    true
  );
});

test('matchesSearchResult does not match a member on class name alone', () => {
  assert.equal(
    matchesSearchResult(
      {
        category: 'member',
        label: 'value()',
        qualifiedName: 'org.springframework.security.access.prepost.PreAuthorize',
        url: 'org/springframework/security/access/prepost/PreAuthorize.html#value()',
      },
      'org.springframework.security.access.prepost.PreAuthorize'
    ),
    false
  );
});

test('renderSearchResultLine includes the full class name for type and member results', () => {
  assert.equal(
    renderSearchResultLine({
      category: 'type',
      label: 'PreAuthorize',
      qualifiedName: 'org.springframework.security.access.prepost.PreAuthorize',
      url: 'org/springframework/security/access/prepost/PreAuthorize.html',
    }),
    '- [type] **PreAuthorize** — org.springframework.security.access.prepost.PreAuthorize'
  );

  assert.equal(
    renderSearchResultLine({
      category: 'member',
      label: 'join(Object[], String)',
      qualifiedName: 'org.apache.commons.lang3.StringUtils',
      url: 'org/apache/commons/lang3/StringUtils.html#join(java.lang.Object[],java.lang.String)',
    }),
    '- [member] **join(Object[], String)** — org.apache.commons.lang3.StringUtils'
  );
});

test('renderSearchResponse reports the total and lists only the requested page', () => {
  const results = [
    {
      category: 'type',
      label: 'Widget',
      qualifiedName: 'com.example.Widget',
      url: 'com/example/Widget.html',
    },
    {
      category: 'member',
      label: 'run()',
      qualifiedName: 'com.example.Widget',
      url: 'com/example/Widget.html#run--',
    },
    {
      category: 'package',
      label: 'com.example',
      url: 'com/example/package-summary.html',
    },
  ];

  const rendered = renderSearchResponse(3, results.slice(1), 1, 2);
  assert.match(rendered, /^Found 3 result\(s\); showing 2-3\./);
  assert.equal(rendered.split('\n').filter((line) => line.startsWith('- ')).length, 2);
  assert.doesNotMatch(rendered, /More results available/);
});

test('renderSearchResponse points to the next offset when results are truncated', () => {
  const rendered = renderSearchResponse(
    1120,
    [
      {
        category: 'member',
        label: 'get()',
        qualifiedName: 'com.example.Widget',
        url: 'com/example/Widget.html#get--',
      },
    ],
    0,
    1
  );

  assert.match(rendered, /^Found 1120 result\(s\); showing 1-1\./);
  assert.match(rendered, /--offset 1 --limit 1/);
});
