# The 60 test cases

Measured with the real engine on 2026-12-27. Inputs are written as JSON strings, so `\n` is a line break.

| No. | Case | Input | Today | After phase 2 | After phase 3 |
| --- | --- | --- | --- | --- | --- |
| 1 | missing comma, props | `"{\"a\":1 \"b\":2}"` | safe | safe | safe |
| 2 | missing comma, array | `"[1 2]"` | safe | safe | safe |
| 3 | trailing comma | `"{\"a\":1,}"` | safe | safe | safe |
| 4 | double comma | `"{\"a\":1,,\"b\":2}"` | manual | safe | safe |
| 5 | leading comma | `"[,1]"` | manual | manual | manual |
| 6 | missing colon | `"{\"a\" 1}"` | safe | safe | safe |
| 7 | = instead of : | `"{\"a\"=1}"` | manual | safe | safe |
| 8 | ; instead of , | `"{\"a\":1;\"b\":2}"` | manual | safe | safe |
| 9 | => instead of : | `"{\"a\"=>1}"` | manual | safe | safe |
| 10 | single quotes | `"{'a':'b'}"` | safe | safe | safe |
| 11 | single quotes w/ inner dq | `"{'a':'say \"hi\"'}"` | manual | safe | safe |
| 12 | single quotes escaped | `"{'a':'it\\'s'}"` | manual | safe | safe |
| 13 | smart quotes | `"{“a”:“b”}"` | manual | safe | safe |
| 14 | backticks | ```` "{`a`:`b`}" ```` | manual | safe | safe |
| 15 | unquoted key | `"{a:1}"` | manual | safe | safe |
| 16 | unquoted key + value | `"{name:\"John\",age:3}"` | manual | safe | safe |
| 17 | unquoted value | `"{\"a\":John}"` | manual | manual | manual (likely with the plain-word repair) |
| 18 | Python literals | `"{\"a\":True,\"b\":None,\"c\":False}"` | manual | manual | likely |
| 19 | undefined | `"{\"a\":undefined}"` | manual | manual | manual |
| 20 | NaN | `"{\"a\":NaN}"` | manual | manual | manual |
| 21 | uppercase TRUE | `"{\"a\":TRUE}"` | manual | manual | manual |
| 22 | line comment | `"{\"a\":1 // hi\n}"` | manual | manual | likely |
| 23 | block comment | `"{/* hi */\"a\":1}"` | manual | manual | likely |
| 24 | hash comment | `"{\"a\":1 # hi\n}"` | manual | manual | likely |
| 25 | missing closing brace | `"{\"a\":{\"b\":1}"` | safe | safe | safe |
| 26 | missing closing bracket | `"{\"a\":[1,2}"` | manual | safe | safe |
| 27 | extra closing brace | `"{\"a\":1}}"` | manual | manual | manual |
| 28 | mismatched closer | `"[1,2}"` | manual | manual | manual |
| 29 | missing outer braces | `"\"a\":1,\"b\":2"` | manual | manual | likely |
| 30 | two docs NDJSON | `"{\"a\":1}\n{\"a\":2}"` | manual | manual | likely |
| 31 | missing close quote key | `"{\"name: \"John\"}"` | manual | manual | likely |
| 32 | missing close quote key, multi | `"{\n  \"name: \"John\",\n  \"x\": 1\n}"` | manual | manual | likely |
| 33 | missing close quote value EOL | `"{\n  \"a\": \"x,\n  \"b\": 1\n}"` | manual | manual | likely |
| 34 | missing close quote value last | `"{\n  \"a\": \"x\n}"` | manual | manual | likely |
| 35 | missing open quote value | `"{\"a\": x\"}"` | manual | manual | manual |
| 36 | missing open quote key | `"{name\": 1}"` | manual | manual | manual |
| 37 | raw newline in string | `"{\"a\":\"x\ny\"}"` | manual | manual | likely |
| 38 | raw tab in string | `"{\"a\":\"x\ty\"}"` | manual | safe | safe |
| 39 | bad escape \x | `"{\"a\":\"C:\\Users\\x\"}"` | manual | manual | manual |
| 40 | unescaped inner quotes | `"{\"a\":\"say \"hi\" now\"}"` | manual | manual | manual |
| 41 | leading zero | `"{\"a\":01}"` | manual | manual | manual |
| 42 | plus sign | `"{\"a\":+1}"` | manual | safe | safe |
| 43 | .5 | `"{\"a\":.5}"` | manual | safe | safe |
| 44 | 5. | `"{\"a\":5.}"` | manual | manual | manual |
| 45 | hex | `"{\"a\":0x1F}"` | manual | manual | manual |
| 46 | 1,000 | `"{\"a\":1,000}"` | manual | manual | manual |
| 47 | BOM | `"\ufeff{\"a\":1}"` | manual | safe | safe |
| 48 | nbsp whitespace | `"{\u00a0\"a\":1}"` | manual | safe | safe |
| 49 | code fence | ```` "```json\n{\"a\":1}\n```" ```` | manual | safe | safe |
| 50 | JS assignment | `"const x = {\"a\":1};"` | manual | manual | manual |
| 51 | trailing semicolon | `"{\"a\":1};"` | manual | safe | safe |
| 52 | ellipsis | `"[1,2,...]"` | manual | manual | manual |
| 53 | escaped json | `"{\\\"a\\\":1}"` | manual | manual | manual |
| 54 | JSONP | `"cb({\"a\":1})"` | manual | manual | manual |
| 55 | string concat | `"{\"a\":\"x\" + \"y\"}"` | manual | manual | manual |
| 56 | ObjectId() | `"{\"_id\":ObjectId(\"5f\")}"` | manual | manual | manual |
| 57 | truncated mid string | `"{\"a\":1,\"b\":\"hel"` | manual | manual | manual |
| 58 | truncated after comma | `"{\"a\":1,"` | manual | manual | manual |
| 59 | truncated after colon | `"{\"a\":"` | manual | manual | manual |
| 60 | user's example | `"{\n  \"name: \"John\",\n  \"active\": true\n  \"contact\": {\n    \"city\": \"Dhaka\",\n    \"email\": \"john@example.com\n  }\n  \"roles\": [\n    \"editor\n    \"viewer\n  ]\n}"` | manual | manual | likely |

With the plain-word repair: **24 safe, 13 likely, 23 manual**. Earlier phase results above remain historical.
The repair for a colon or comma typed inside the quotes (`{"age:" 30}`) is not built and changes no case.
