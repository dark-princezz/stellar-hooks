#![no_std]
use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, String};

#[contracttype]
#[derive(Clone)]
pub struct Proposal {
    pub id: u64,
    pub title: String,
    pub yes_votes: u64,
    pub no_votes: u64,
}

#[contract]
pub struct DaoVotingContract;

#[contractimpl]
impl DaoVotingContract {
    pub fn create_proposal(env: Env, creator: Address, title: String) -> u64 {
        creator.require_auth();
        let id: u64 = env.storage().instance().get(&title).unwrap_or(0) + 1;
        env.storage().instance().set(&title, &id);
        id
    }
}
