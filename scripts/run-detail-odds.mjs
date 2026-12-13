import { runDetailOddsRound } from "../src/collector/detailOddsRound.js";
const result=await runDetailOddsRound();
console.log(JSON.stringify(result,null,2));
process.exitCode=result.ok?0:1;
