//! The arithmetic that decides Phase 4c.
//!
//! Falcon-512 verification is dominated by one inverse NTT over 512
//! coefficients modulo q = 12289. Nothing here verifies a signature; this is the
//! transform alone, in the same `no_std`-friendly, no-floating-point form a real
//! verifier would use, so the compute-unit cost measured by the benchmark is the
//! cost a verifier would actually pay for that part.
//!
//! Reduction is `u64 % q` rather than Montgomery or Barrett — deliberately the
//! *slow, obvious* implementation, so the number is an upper bound rather than a
//! best case. An optimised verifier can only come in under it.

//! Everything works on slices rather than fixed arrays: an SBF stack frame is
//! capped at 4 KiB, and three 512-coefficient buffers is 12 KiB. A real verifier
//! has the same constraint, so the shape here is the shape it would need.

pub const N: usize = 512;
pub const Q: u64 = 12289;

#[inline]
fn mulmod(a: u64, b: u64) -> u64 {
    (a * b) % Q
}

pub fn powmod(base: u64, mut exponent: u64) -> u64 {
    let mut result = 1u64;
    let mut b = base % Q;
    while exponent > 0 {
        if exponent & 1 == 1 {
            result = mulmod(result, b);
        }
        b = mulmod(b, b);
        exponent >>= 1;
    }
    result
}

/// Inverse modulo q. q is prime, so a^(q-2) works and needs no extended Euclid.
pub fn invmod(a: u64) -> u64 {
    powmod(a, Q - 2)
}

fn bit_reverse(mut x: usize) -> usize {
    let mut y = 0usize;
    for _ in 0..9 {
        y = (y << 1) | (x & 1);
        x >>= 1;
    }
    y
}

/// Bit-reversal permutation over N = 2^9 points. It is its own inverse.
fn permute(coeffs: &mut [u64]) {
    for i in 0..N {
        let j = bit_reverse(i);
        if j > i {
            coeffs.swap(i, j);
        }
    }
}

/// The butterflies alone: X_k = sum_j x_j root^(jk), in place.
fn butterflies(coeffs: &mut [u64], root: u64) {
    let mut length = 2usize;
    while length <= N {
        let step = powmod(root, (2 * N / length) as u64);
        for start in (0..N).step_by(length) {
            let mut w = 1u64;
            let half = length / 2;
            for index in 0..half {
                let u = coeffs[start + index];
                let v = mulmod(coeffs[start + index + half], w);
                coeffs[start + index] = (u + v) % Q;
                coeffs[start + index + half] = (u + Q - v) % Q;
                w = mulmod(w, step);
            }
        }
        length <<= 1;
    }
}

/// Cooley-Tukey NTT. `root` must be a primitive 2N-th root of unity mod q.
pub fn ntt(coeffs: &mut [u64], root: u64) {
    assert_eq!(coeffs.len(), N);
    permute(coeffs);
    butterflies(coeffs, root);
}

/// Inverse of `ntt`, and the exact inverse or it is worthless.
///
/// `butterflies(u)` computes the transform of the vector whose bit-reversed
/// order is `u`, so `butterflies(permute(x))` is the forward transform of `x`.
/// Run the same shape with the inverse root over `permute(X)` and the two
/// permutations cancel, leaving N·x; divide by N and you are back where you
/// started. Two earlier versions got the order wrong (butterflies-then-permute,
/// and the Falcon reference's reverse-elements-1.. trick, which belongs to its
/// negacyclic transform, not this one) and did not round trip.
pub fn intt(coeffs: &mut [u64], root: u64) {
    assert_eq!(coeffs.len(), N);
    permute(coeffs);
    butterflies(coeffs, invmod(root));
    let n_inv = invmod(N as u64);
    for coefficient in coeffs.iter_mut() {
        *coefficient = mulmod(*coefficient, n_inv);
    }
}

/// Deterministic, non-zero starting vector — no `rand` in a program.
pub fn fill_vector(out: &mut [u64], seed: u64) {
    assert_eq!(out.len(), N);
    let mut state = seed | 1;
    for slot in out.iter_mut() {
        state = state
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        *slot = (state >> 33) % Q;
    }
}

/// Sum of coefficients mod q — a cheap fingerprint for comparing vectors in
/// return data where shipping 512 coefficients back would cost more than the
/// transform itself.
pub fn checksum(coeffs: &[u64]) -> u64 {
    let mut total = 0u64;
    for coefficient in coeffs.iter() {
        total = (total + coefficient) % Q;
    }
    total
}
