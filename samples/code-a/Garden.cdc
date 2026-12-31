access(all) contract Garden {

    access(all) event Planted(id: UInt64, kind: String)

    access(all) resource Flower {
        access(all) let id: UInt64
        access(all) let kind: String

        init(kind: String) {
            self.id = self.uuid
            self.kind = kind
        }
    }

    access(all) resource Bed {
        access(self) var flowers: @{UInt64: Flower}

        access(all) fun plant(_ flower: @Flower) {
            let old <- self.flowers[flower.id] <- flower
            destroy old
        }

        init() { self.flowers <- {} }
    }

    access(all) fun seed(kind: String): @Flower {
        pre { kind.length > 0: "A flower needs a name" }
        let flower <- create Flower(kind: kind)
        emit Planted(id: flower.id, kind: flower.kind)
        return <- flower
    }
}
