export interface ModerationResult {
    status: 'PUBLISHED' | 'QUARANTINED';
    reason?: string;
}
/**
 * Async-ready spam/profanity/link moderation filter for customer reviews.
 */
export declare function moderateReviewContent(reviewText?: string | null): ModerationResult;
/**
 * Computes Bayesian weighted rating average so low-count 5.0 stores
 * do not outrank established high-volume 4.6 stores.
 */
export declare function computeBayesianAverage(params: {
    ratingSum: number;
    ratingCount: number;
    priorCount?: number;
    priorMean?: number;
}): number;
export declare function publishReviewAndAggregate(params: {
    restaurantId: string;
    ratingId: string;
    restaurantRating: number;
}): Promise<{
    avg_rating: number;
    rating_count: number;
}>;
//# sourceMappingURL=reviewModeration.service.d.ts.map