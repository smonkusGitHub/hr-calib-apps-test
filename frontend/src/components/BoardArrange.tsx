import {BOARD_ARRANGEMENTS,type BoardArrangement} from "../boardArrangement";
import {useApp} from "../context";
import {ChoiceMenu} from "./ChoiceMenu";
export function BoardArrange(){const {boardArrangement='recent',setBoardArrangement}=useApp();return <div className="board-arrange"><span>Arrange</span><ChoiceMenu label="Arrange employees" value={boardArrangement} options={[...BOARD_ARRANGEMENTS]} onChange={value=>setBoardArrangement?.(value as BoardArrangement)}/></div>}
