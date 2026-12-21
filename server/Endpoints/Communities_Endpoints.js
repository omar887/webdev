
const express = require("express");
const scripts = require("../Database_scripts/community_scripts");
const verifytoken = require("../Authentication/authenticate");
const leaderboard = require("../Cashe/leaderboards.js");
const votes = require("../Database_scripts/votes_scripts");
const isimageurl = require("./imageurl");
const router = express.Router();
// Get all communities
router.get("/communities", verifytoken.optional, async (req, res) => {
    try {
        const userId = req.user ? req.user.id : null;
        const communities = await scripts.getAllCommunities(userId);
        res.json({ communities });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to get communities" });
    }
});
// Get a specific community
router.get("/communities/:id", verifytoken.optional, async (req, res) => {
    try {
        const id = req.params.id;
        const userId = req.user ? req.user.id : null;
        const community = /^\d+$/.test(id)
            ? await scripts.getCommunityById(id, userId)
            : await scripts.getCommunityByName(id, userId);
        if (!community) {
            return res.status(404).json({ error: "Community not found" });
        }
        res.json({ community });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to get community" });
    }
});
// Get community posts
router.get("/communities/:id/posts", verifytoken.optional, async (req, res) => {
    try {
        const key = req.params.id;
        const userId = req.user ? req.user.id : null;
        const community = /^\d+$/.test(key)
            ? await scripts.getCommunityById(key, userId)
            : await scripts.getCommunityByName(key, userId);
        if (!community) {
            return res.status(404).json({ error: "Community not found" });
        }

        const inpLimit = parseInt(req.query.limit);
        const inpOffset = parseInt(req.query.offset);
        const offset = Math.max(Number.isNaN(inpOffset) ? 0 : inpOffset, 0);
        const limit = Math.min(Math.max(Number.isNaN(inpLimit) ? 25 : inpLimit, 1), 50);

        const { ids, hasMore } = await leaderboard.getPostIds("hot", community.id, offset, limit);
        const posts = await scripts.getCommunityPosts(community.id, userId, ids);

        let myVotes = {};
        if (userId && ids.length > 0) {
            const status = await votes.getVotesStatus(userId, ids, []);
            myVotes = status.posts;
        }

        res.json({
            posts: posts.map((p) => ({ ...p, user_vote: myVotes[p.id] ?? 0 })),
            hasMore,
            nextOffset: offset + ids.length,
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to get community posts" });
    }
});
// Get community members
router.get("/communities/:id/members", verifytoken, async (req, res) => {
    try {
        const id = req.params.id;
        const community = await scripts.getCommunityById(id, req.user.id);

        if (!community) {
            return res.status(404).json({ error: "Community not found" });
        }
        const members = await scripts.getCommunityMembers(id, req.user.id);
        res.json({ members });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to get community members" });
    }
});
// Create a community
router.post("/communities", verifytoken, async (req, res) => {
    try {
        const { name, title, description, visibility = "public",
                is_nsfw = false, image = null, banner_url = null } = req.body;

        if (typeof name !== "string" || !name.trim() ||
            typeof title !== "string" || !title.trim()) {
            return res.status(400).json({ error: "Name and title are required" });
        }

        if (!["public", "restricted", "private"].includes(visibility) ||
            typeof is_nsfw !== "boolean" ||
            (description != null && typeof description !== "string") ||
            (image !== null && (typeof image !== "string" || (image && !isimageurl(image)))) ||
            (banner_url !== null && (typeof banner_url !== "string" || (banner_url && !isimageurl(banner_url))))) {
            return res.status(400).json({ error: "Invalid community data" });
        }
        const community = await scripts.createCommunity(
            name, title, description, req.user.id, visibility, is_nsfw, image, banner_url
        );
        res.status(201).json({ community });

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to create community" });
    }
});


// Join a community
router.post("/communities/:id/members", verifytoken, async (req, res) => {
    try {
        const id = req.params.id;
        const community = await scripts.getCommunityById(id, req.user.id);
        if (!community) {
            return res.status(404).json({ error: "Community not found" });
        }

        const result = await scripts.joinCommunity(id, req.user.id);
        if (result === 0) {
            return res.status(409).json({ error: "Unable to join community" });
        }

        res.status(201).json({ message: "Joined successfully", is_member: true });

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to join community" });
    }
});




// Update a community
router.patch("/communities/:id", verifytoken, async (req, res) => {
    try {
        const id = req.params.id;
        const userId = req.user.id;
        const community = await scripts.getCommunityById(id, userId);
        if (!community) {
            return res.status(404).json({ error: "Community not found" });
        }

        if (String(community.creator) !== String(userId)) {
            return res.status(403).json({ error: "Only the creator can update this community" });
        }

        const { title, description, visibility, is_nsfw, image, banner_url } = req.body || {};

        if (title === undefined && description === undefined && visibility === undefined && is_nsfw === undefined && image === undefined && banner_url === undefined) {
            return res.status(400).json({ error: "No fields to update" });
        }
        if ((title !== undefined && (typeof title !== "string" || !title.trim())) ||
            (description != null && typeof description !== "string") ||
            (visibility !== undefined && !["public", "restricted", "private"].includes(visibility)) ||
            (is_nsfw !== undefined && typeof is_nsfw !== "boolean") ||
            (image != null && (typeof image !== "string" || (image && !isimageurl(image)))) ||
            (banner_url != null && (typeof banner_url !== "string" || (banner_url && !isimageurl(banner_url))))) {
            return res.status(400).json({ error: "Invalid community data" });
        }
        const updatedCommunity = await scripts.updateCommunity(
            id, userId, title, description, visibility, is_nsfw, image, banner_url
        );
        if (!updatedCommunity) {
            return res.status(404).json({ error: "Community not found" });
        }

        res.json({ community: updatedCommunity });

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to update community" });
    }
});

router.delete("/communities/:id", verifytoken, async (req, res) => {
    try {
        const id = req.params.id;
        const userId = req.user.id;
        const community = await scripts.getCommunityById(id, userId);

        if (!community) {
            return res.status(404).json({ error: "Community not found" });
        }
        if (String(community.creator) !== String(userId)) {
            return res.status(403).json({ error: "Only the creator can delete this community" });
        }
        const deletedCommunity = await scripts.deleteCommunity(id, userId);

        if (!deletedCommunity) {
            return res.status(404).json({ error: "Community not found" });
        }

        res.status(204).end();

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to delete community" });
    }
});
// Leave a community
router.delete("/communities/:id/members/me", verifytoken, async (req, res) => {
    try {
        const id = req.params.id;
        const userId = req.user.id;
        const community = await scripts.getCommunityById(id, userId);

        if (!community) {
            return res.status(404).json({ error: "Community not found" });
        }

        if (String(community.creator) === String(userId)) {
            return res.status(403).json({ error: "The creator cannot leave the community" });
        }

        const membership = await scripts.leaveCommunity(id, userId);
        if (!membership) {
            return res.status(404).json({ error: "Membership not found" });
        }
        res.json({ message: "Left successfully", is_member: false });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to leave community" });
    }
});
module.exports = router;