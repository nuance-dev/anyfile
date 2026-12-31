use std::hash::poseidon;

// Proves that someone is old enough without saying how old they are
fn main(birth_year: Field, secret: Field, commitment: pub Field, this_year: pub u32, min_age: pub u32) {
    let computed = poseidon::bn254::hash_2([birth_year, secret]);
    assert(computed == commitment, "not the committed birth year");

    let age = this_year - (birth_year as u32);
    assert(age >= min_age);
}

#[test(should_fail)]
fn too_young() {
    let c = poseidon::bn254::hash_2([2015, 7]);
    main(2015, 7, c, 2024, 18);
}
