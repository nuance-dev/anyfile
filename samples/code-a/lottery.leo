// Everyone has the same chance, and nobody sees the tickets.
program lottery.aleo {
    record Ticket {
        owner: address,
        number: u32,
    }

    mapping sold: u8 => u32;

    async transition buy(number: u32) -> (Ticket, Future) {
        assert(number > 0u32);
        let ticket: Ticket = Ticket {
            owner: self.caller,
            number: number,
        };
        return (ticket, finalize_buy());
    }

    async function finalize_buy() {
        let count: u32 = Mapping::get_or_use(sold, 0u8, 0u32);
        assert(count < 1000u32);
        Mapping::set(sold, 0u8, count + 1u32);
    }

    transition is_winner(ticket: Ticket, winning: u32) -> bool {
        return ticket.number == winning;
    }
}
