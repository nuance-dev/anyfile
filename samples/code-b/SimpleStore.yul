// Keeps one number. No compiler help, only the machine.
object "SimpleStore" {
    code {
        datacopy(0, dataoffset("runtime"), datasize("runtime"))
        return(0, datasize("runtime"))
    }
    object "runtime" {
        code {
            if callvalue() { revert(0, 0) }

            switch shr(224, calldataload(0))
            case 0x60fe47b1 /* set(uint256) */ {
                sstore(0, calldataload(4))
                log1(0, 0, 0x012c78e2b84325878b1bd9d250d772cfe5bda7722d795f45036fa5e1e6e303fc)
            }
            case 0x6d4ce63c /* get() */ {
                mstore(0, sload(0))
                return(0, 32)
            }
            default { revert(0, 0) }
        }
    }
}
